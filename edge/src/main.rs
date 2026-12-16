//! Buffer Chest's edge: Factorio players (UDP), routed by the port they came to (each name has its own) to the browser
//! tab that holds the name (`players`); the tabs' tunnels and the servers' restricted way out over WebSockets, over the
//! edge's own TLS (`http`, `tls`); the names and their ports (`registry`).
//! Derived from Shulker's edge (github.com/MuNeNiCK/shulker, MIT OR Apache-2.0).

mod dns;
mod frame;
mod host;
mod http;
mod limits;
mod players;
mod registry;
mod tls;
mod wisp;

use std::net::{IpAddr, SocketAddr};
use std::ops::RangeInclusive;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

use tokio::net::TcpListener;

const USAGE: &str = "bufferchest-edge [--http ADDRESS:PORT] [--players IP] [--ports FIRST-LAST] [--domain DOMAIN]
             [--names FILE] [--allow-origin ORIGIN]... [--resolver ADDRESS:PORT] [--quiet]
             [--https ADDRESS:PORT [--tls-dir DIR] [--acme URL]]
             [--limit-ip-per-minute N] [--limit-ip-at-once N] [--limit-tab-mib N] [--limit-wisp-mib N]
             [--limit-total-mib N]

  --http          the tunnels (/v1/host) and the servers' way out (/v1/wisp/), without TLS (127.0.0.1:8787); with
                  --https, the ACME challenges too (it must take port 80 of the edge's address)
  --https         the same over the edge's own TLS, for edge.DOMAIN: its certificate from Let's Encrypt (HTTP-01),
                  kept in --tls-dir (.) and renewed
  --acme          the ACME directory                       (https://acme-v02.api.letsencrypt.org/directory)
  --players       the address the players' UDP ports are at                                (0.0.0.0)
  --ports         the players' UDP ports: one a name, the address <name>.DOMAIN:<port>     (34200-34299)
  --limit-*       new connections (a player: a client address) an address may open a minute (120) and hold at
                  once (64), for each listener; MiB a second a tab's players (16), a page's servers' way out (8), the
                  edge in all (0: none)
  --domain        the servers' addresses are <name>.DOMAIN                                 (bufferchest.localhost)
  --names         where the names are kept                                                 (names.json)
  --allow-origin  a page origin the WebSockets serve (repeatable; none: every page)
  --resolver      where the servers' allowed DNS questions go                              (1.1.1.1:53)";

fn range(s: &str) -> Option<RangeInclusive<u16>> {
    let (a, b) = s.split_once('-')?;
    let (a, b): (u16, u16) = (a.parse().ok()?, b.parse().ok()?);
    (a > 0 && a <= b).then_some(a..=b)
}

#[tokio::main]
async fn main() -> ExitCode {
    let mut http_at: SocketAddr = "127.0.0.1:8787".parse().unwrap();
    let mut players_ip: IpAddr = "0.0.0.0".parse().unwrap();
    let mut ports = 34200..=34299;
    let mut domain = "bufferchest.localhost".to_owned();
    let mut names = PathBuf::from("names.json");
    let mut origins: Vec<String> = Vec::new();
    let mut resolver: SocketAddr = "1.1.1.1:53".parse().unwrap();
    let mut verbose = true;
    let mut https_at: Option<SocketAddr> = None;
    let mut tls_dir = PathBuf::from(".");
    let mut acme = "https://acme-v02.api.letsencrypt.org/directory".to_owned();
    let mut limits = limits::Config::default();
    const MIB: u64 = 1024 * 1024;
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        let mut value = || args.next().unwrap_or_default();
        let ok = match a.as_str() {
            "--http" => value().parse().map(|v| http_at = v).is_ok(),
            "--players" => value().parse().map(|v| players_ip = v).is_ok(),
            "--ports" => range(&value()).map(|v| ports = v).is_some(),
            "--domain" => {
                domain = value().trim_matches('.').to_ascii_lowercase();
                !domain.is_empty()
            }
            "--names" => {
                names = PathBuf::from(value());
                true
            }
            "--allow-origin" => {
                origins.push(value());
                true
            }
            "--resolver" => value().parse().map(|v| resolver = v).is_ok(),
            "--https" => value().parse().map(|v| https_at = Some(v)).is_ok(),
            "--tls-dir" => {
                tls_dir = PathBuf::from(value());
                true
            }
            "--acme" => {
                acme = value();
                true
            }
            "--limit-ip-per-minute" => value()
                .parse()
                .map(|v| limits.per_ip_per_minute = v)
                .is_ok(),
            "--limit-ip-at-once" => value().parse().map(|v| limits.per_ip_at_once = v).is_ok(),
            "--limit-tab-mib" => value()
                .parse::<u64>()
                .map(|v| limits.tab_bytes = v * MIB)
                .is_ok(),
            "--limit-wisp-mib" => value()
                .parse::<u64>()
                .map(|v| limits.wisp_bytes = v * MIB)
                .is_ok(),
            "--limit-total-mib" => value()
                .parse::<u64>()
                .map(|v| limits.total_bytes = v * MIB)
                .is_ok(),
            "--quiet" => {
                verbose = false;
                true
            }
            _ => false,
        };
        if !ok {
            eprintln!("{USAGE}");
            return ExitCode::from(2);
        }
    }
    let registry = match registry::Registry::open(Some(names.clone()), ports.clone()) {
        Ok(r) => Arc::new(r),
        Err(e) => {
            eprintln!("bufferchest-edge: the names: {e}");
            return ExitCode::FAILURE;
        }
    };
    let http_listener = match TcpListener::bind(http_at).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("bufferchest-edge: listening: {e}");
            return ExitCode::FAILURE;
        }
    };
    let player_sockets = match players::bind(players_ip, ports.clone()).await {
        Ok(s) => s,
        Err(e) => {
            eprintln!("bufferchest-edge: listening for players: {e}");
            return ExitCode::FAILURE;
        }
    };
    // (the process's TLS: rustls with ring, for the edge's own certificate and its HTTPS clients. ring has no
    // post-quantum key exchange, which rustls now marks; it builds with no C toolchain beyond cc)
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let challenges: tls::Challenges = Default::default();
    let https = match https_at {
        Some(at) => {
            let current = tls::Acme {
                name: format!("edge.{domain}"),
                dir: tls_dir,
                directory: acme,
                proof: tls::Proof::Http(challenges.clone()),
            }
            .start();
            match TcpListener::bind(at).await {
                Ok(l) => Some((l, tls::acceptor(current))),
                Err(e) => {
                    eprintln!("bufferchest-edge: listening: {e}");
                    return ExitCode::FAILURE;
                }
            }
        }
        None => None,
    };
    let domain: Arc<str> = domain.into();
    let limits = limits::Limits::new(limits);
    // (the addresses with nothing open and nothing opened in the last minute are forgotten)
    let sweeping = limits.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(60));
        loop {
            tick.tick().await;
            for doors in [&sweeping.http, &sweeping.players] {
                doors.sweep();
            }
        }
    });
    let state = Arc::new(http::State {
        registry: registry.clone(),
        domain: domain.clone(),
        policy: Arc::new(wisp::Policy {
            verbose,
            ..wisp::Policy::standard(resolver)
        }),
        origins: (!origins.is_empty()).then_some(origins),
        challenges,
        limits: limits.clone(),
        verbose,
    });
    eprintln!(
        "bufferchest-edge: {domain}; players on UDP {players_ip}:{}-{}, the tunnels and Wisp on {}; names in {}",
        ports.start(),
        ports.end(),
        http_listener.local_addr().unwrap_or(http_at),
        names.display()
    );
    // (names no tab claimed for 90 days are given back, looked at hourly)
    let keeper = registry.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(3600));
        loop {
            tick.tick().await;
            let gone = keeper.give_back_unused(registry::now());
            if gone > 0 {
                eprintln!("bufferchest-edge: {gone} unused name(s) given back");
            }
        }
    });
    let tls_side = {
        let state = state.clone();
        async move {
            match https {
                Some((listener, acceptor)) => http::serve(listener, Some(acceptor), state).await,
                None => std::future::pending().await,
            }
        }
    };
    let players = Arc::new(players::Context {
        registry,
        limits,
        verbose,
    });
    let result = tokio::select! {
        r = http::serve(http_listener, None, state) => r,
        r = tls_side => r,
        r = players::serve(player_sockets, players) => r,
        _ = tokio::signal::ctrl_c() => Ok(()),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("bufferchest-edge: {e}");
            ExitCode::FAILURE
        }
    }
}
