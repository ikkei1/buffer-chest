//! Factorio players: UDP on the edge's ports, one a name (`registry`). A Factorio client sends nothing the edge could
//! route by (no name: its first datagram is the version and a request id), so the port it came to says which server:
//! the tab that holds the port's name. Each client address is carried through that tab's tunnel as a stream of kind
//! `KIND_UDP` (the guest's UDP port, then each datagram its length then its bytes, both ways) until it is idle. The
//! game's data is not read. A port whose name no tab holds drops what comes (the client says it could not connect).

use std::collections::HashMap;
use std::io;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use tokio::net::UdpSocket;
use tokio::sync::mpsc;
use tokio::task::JoinSet;
use tokio::time::timeout;

use crate::frame::{CLOSE_END, KIND_UDP};
use crate::host::{FromTab, ToTab};
use crate::limits::Limits;
use crate::registry::{Lookup, Registry};

/// The guest's port a Factorio server listens on.
pub const GUEST_PORT: u16 = 34197;
/// A client with no datagram either way for this long is let go (a game in progress sends every tick).
const IDLE: Duration = Duration::from_secs(30);
/// Datagrams of one client waiting for the tunnel: beyond, they are dropped (it is UDP).
const QUEUE: usize = 512;
/// The largest datagram taken (Factorio's are about 500 bytes at most).
const DATAGRAM_MAX: usize = 65535;

pub struct Context {
    pub registry: Arc<Registry>,
    pub limits: Arc<Limits>,
    pub verbose: bool,
}

/// Bind the edge's player ports: each port of `range` at `ip`.
pub async fn bind(
    ip: std::net::IpAddr,
    range: std::ops::RangeInclusive<u16>,
) -> io::Result<Vec<UdpSocket>> {
    let mut sockets = Vec::new();
    for port in range {
        let socket = UdpSocket::bind(SocketAddr::new(ip, port))
            .await
            .map_err(|e| io::Error::new(e.kind(), format!("UDP {ip}:{port}: {e}")))?;
        sockets.push(socket);
    }
    Ok(sockets)
}

/// Carry the players of every port in `sockets`, until one of them fails.
pub async fn serve(sockets: Vec<UdpSocket>, ctx: Arc<Context>) -> io::Result<()> {
    let mut ports = JoinSet::new();
    for socket in sockets {
        ports.spawn(serve_port(socket, ctx.clone()));
    }
    match ports.join_next().await {
        Some(Ok(r)) => r,
        Some(Err(e)) => Err(io::Error::other(e)),
        None => std::future::pending().await,
    }
}

/// One port's players.
async fn serve_port(socket: UdpSocket, ctx: Arc<Context>) -> io::Result<()> {
    let port = socket.local_addr()?.port();
    let socket = Arc::new(socket);
    let mut flows: HashMap<SocketAddr, mpsc::Sender<Vec<u8>>> = HashMap::new();
    let (ended_tx, mut ended) = mpsc::unbounded_channel::<SocketAddr>();
    let mut buf = vec![0u8; DATAGRAM_MAX];
    loop {
        tokio::select! {
            received = socket.recv_from(&mut buf) => {
                let (n, from) = match received {
                    Ok(r) => r,
                    // (on some systems an ICMP "port unreachable" for an earlier send comes back as an error here)
                    Err(e) if e.kind() == io::ErrorKind::ConnectionReset => continue,
                    Err(e) => return Err(e),
                };
                let datagram = &buf[..n];
                if let Some(flow) = flows.get(&from) {
                    if let Err(mpsc::error::TrySendError::Closed(_)) = flow.try_send(datagram.to_vec()) {
                        flows.remove(&from);
                    }
                    continue;
                }
                // a new client: the port's name, if a tab holds it
                let Some((name, Lookup::Online(host))) = ctx.registry.lookup_port(port) else { continue };
                let Some(admitted) = ctx.limits.players.admit(from.ip()) else { continue };
                let Some((to_tab, from_tab)) = host.open(KIND_UDP, &name, &from.to_string()).await else {
                    continue;
                };
                if ctx.verbose {
                    eprintln!("[edge] player {from}: to {name} (port {port})");
                }
                let (tx, rx) = mpsc::channel(QUEUE);
                let _ = tx.try_send(datagram.to_vec());
                flows.insert(from, tx);
                let (socket, ended_tx, verbose) = (socket.clone(), ended_tx.clone(), ctx.verbose);
                tokio::spawn(async move {
                    let _admitted = admitted;
                    flow(socket, from, to_tab, from_tab, rx).await;
                    if verbose {
                        eprintln!("[edge] player {from}: gone");
                    }
                    let _ = ended_tx.send(from);
                });
            }
            Some(gone) = ended.recv() => {
                flows.remove(&gone);
            }
        }
    }
}

/// One client: its datagrams to the tab (after the guest's port), the tab's back to it, until idle.
async fn flow(
    socket: Arc<UdpSocket>,
    client: SocketAddr,
    to_tab: ToTab,
    mut from_tab: FromTab,
    mut rx: mpsc::Receiver<Vec<u8>>,
) {
    let up = async {
        if !to_tab.send(&GUEST_PORT.to_be_bytes()).await {
            return;
        }
        loop {
            match timeout(IDLE, rx.recv()).await {
                Ok(Some(d)) => {
                    if !to_tab.send(&frame(&d)).await {
                        return;
                    }
                }
                _ => return,
            }
        }
    };
    let down = async {
        let mut buf: Vec<u8> = Vec::new();
        while let Some(data) = from_tab.recv().await {
            buf.extend_from_slice(&data);
            loop {
                match unframe(&buf) {
                    Unframed::Datagram(d, used) => {
                        let _ = socket.send_to(d, client).await;
                        buf.drain(..used);
                    }
                    Unframed::More => break,
                    Unframed::Bad => return,
                }
            }
            from_tab.written(data.len()).await;
        }
    };
    tokio::select! {
        () = up => {}
        () = down => {}
    }
    to_tab.close(CLOSE_END).await;
}

/// A datagram as the stream carries it: its length (u32, little-endian), then its bytes.
pub fn frame(d: &[u8]) -> Vec<u8> {
    let mut framed = Vec::with_capacity(4 + d.len());
    framed.extend_from_slice(&(d.len() as u32).to_le_bytes());
    framed.extend_from_slice(d);
    framed
}

#[derive(Debug, PartialEq, Eq)]
pub enum Unframed<'a> {
    /// a datagram, and how many bytes of the buffer it took
    Datagram(&'a [u8], usize),
    /// not yet all of one
    More,
    /// a length no datagram has
    Bad,
}

/// The first datagram in `buf`, as the stream carries it.
pub fn unframe(buf: &[u8]) -> Unframed<'_> {
    let Some(len) = buf
        .get(..4)
        .map(|b| u32::from_le_bytes(b.try_into().unwrap()) as usize)
    else {
        return Unframed::More;
    };
    if len > DATAGRAM_MAX {
        return Unframed::Bad;
    }
    match buf.get(4..4 + len) {
        Some(d) => Unframed::Datagram(d, 4 + len),
        None => Unframed::More,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn datagrams_come_back_as_they_went_in_any_pieces() {
        let mut stream = frame(b"\x02\x00\x00\x02\x01\x19");
        stream.extend(frame(b""));
        stream.extend(frame(&[7u8; 508]));
        let mut got = Vec::new();
        let mut buf = Vec::new();
        for piece in stream.chunks(5) {
            buf.extend_from_slice(piece);
            while let Unframed::Datagram(d, used) = unframe(&buf) {
                got.push(d.to_vec());
                buf.drain(..used);
            }
        }
        assert_eq!(
            got,
            vec![b"\x02\x00\x00\x02\x01\x19".to_vec(), vec![], vec![7u8; 508]]
        );
        assert!(buf.is_empty());
        assert_eq!(unframe(&[0xff, 0xff, 0xff, 0x7f]), Unframed::Bad);
    }
}
