//! The names: each a label under the edge's domain, given at random, kept for the key that asked for it (a key of the
//! host's browser), and given back after 90 days in which no tab claimed it. Each has a UDP port of the edge of its
//! own, from the edge's range, which its players connect to (a Factorio client sends no name the edge could route by):
//! the address is `<name>.<domain>:<port>`, and the same for as long as the name is kept. Kept in a JSON file; which
//! tab holds each name now is in memory only.

use std::collections::HashMap;
use std::ops::RangeInclusive;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::frame::{NAME_INVALID, NAME_OK, NAME_TAKEN};
use crate::host::Host;

/// A name no tab claimed for this long is given back.
pub const KEEP_SECONDS: u64 = 90 * 24 * 60 * 60;
/// The most names one key may hold.
pub const NAMES_PER_KEY: usize = 32;
/// The letters a new name is made of: no 0/o, 1/l/i, which are read for one another.
const LETTERS: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";
const LENGTH: usize = 6;
/// Names for the edge's own use, and names that would mislead.
const RESERVED: &[&str] = &[
    "www",
    "edge",
    "api",
    "app",
    "admin",
    "mail",
    "ns",
    "ns1",
    "ns2",
    "status",
    "help",
    "support",
    "official",
    "factorio",
    "wube",
    "bufferchest",
];

#[derive(Clone, Serialize, Deserialize)]
struct Entry {
    /// the key's 32 bytes, in hex
    key: String,
    created: u64,
    /// the last time a tab claimed it (seconds since 1970)
    used: u64,
    /// its port (0: none yet: the range had none free)
    #[serde(default)]
    port: u16,
}

#[derive(Default, Serialize, Deserialize)]
struct Saved {
    names: HashMap<String, Entry>,
}

struct Inner {
    saved: Saved,
    online: HashMap<String, Arc<Host>>,
    /// port -> name
    ports: HashMap<u16, String>,
}

pub struct Registry {
    path: Option<PathBuf>,
    range: RangeInclusive<u16>,
    inner: Mutex<Inner>,
}

/// Where a name stands.
pub enum Lookup {
    Online(Arc<Host>),
    /// given, but no tab holds it now
    Offline,
    Unknown,
}

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// A label the edge could have given (its letters and length), and not one it keeps for itself.
pub fn valid(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 63
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !name.starts_with('-')
        && !name.ends_with('-')
        && !RESERVED.contains(&name)
}

impl Inner {
    /// A free port of `range`, from a random place in it; None: all are taken.
    fn free_port(&self, range: &RangeInclusive<u16>) -> Option<u16> {
        let (lo, hi) = (*range.start() as u32, *range.end() as u32);
        if hi < lo {
            return None;
        }
        let n = hi - lo + 1;
        let start = rand::random_range(0..n);
        (0..n)
            .map(|i| (lo + (start + i) % n) as u16)
            .find(|p| !self.ports.contains_key(p))
    }

    /// Give each name without a port of the range (none yet, or the range changed) one, while there are free ones.
    fn assign_ports(&mut self, range: &RangeInclusive<u16>) -> bool {
        self.ports.clear();
        let mut names: Vec<String> = self.saved.names.keys().cloned().collect();
        names.sort();
        let mut changed = false;
        for n in &names {
            let p = self.saved.names[n].port;
            if range.contains(&p) && !self.ports.contains_key(&p) {
                self.ports.insert(p, n.clone());
            } else if p != 0 {
                self.saved.names.get_mut(n).unwrap().port = 0;
                changed = true;
            }
        }
        for n in &names {
            if self.saved.names[n].port == 0
                && let Some(p) = self.free_port(range)
            {
                self.saved.names.get_mut(n).unwrap().port = p;
                self.ports.insert(p, n.clone());
                changed = true;
            }
        }
        changed
    }
}

impl Registry {
    /// The names kept in `path` (none: in memory only, for tests), their ports from `range`.
    pub fn open(path: Option<PathBuf>, range: RangeInclusive<u16>) -> std::io::Result<Registry> {
        let saved = match &path {
            Some(p) if p.exists() => serde_json::from_slice(&std::fs::read(p)?)
                .map_err(|e| std::io::Error::other(format!("{}: {e}", p.display())))?,
            _ => Saved::default(),
        };
        let mut inner = Inner {
            saved,
            online: HashMap::new(),
            ports: HashMap::new(),
        };
        let changed = inner.assign_ports(&range);
        let r = Registry {
            path,
            range,
            inner: Mutex::new(inner),
        };
        if changed {
            r.save(&r.inner.lock().unwrap());
        }
        r.give_back_unused(now());
        Ok(r)
    }

    fn save(&self, inner: &Inner) {
        let Some(path) = &self.path else { return };
        let tmp = path.with_extension("tmp");
        let ok = serde_json::to_vec_pretty(&inner.saved)
            .map_err(std::io::Error::other)
            .and_then(|b| std::fs::write(&tmp, b))
            .and_then(|()| std::fs::rename(&tmp, path));
        if let Err(e) = ok {
            eprintln!("[edge] names: not saved to {}: {e}", path.display());
        }
    }

    /// Give back the names no tab claimed for `KEEP_SECONDS` (none held now).
    pub fn give_back_unused(&self, now: u64) -> usize {
        let mut inner = self.inner.lock().unwrap();
        let Inner {
            saved,
            online,
            ports,
        } = &mut *inner;
        let before = saved.names.len();
        saved.names.retain(|name, e| {
            online.contains_key(name) || now.saturating_sub(e.used) < KEEP_SECONDS
        });
        ports.retain(|_, name| saved.names.contains_key(name));
        let gone = before - saved.names.len();
        if gone > 0 {
            self.save(&inner);
        }
        gone
    }

    /// `host` (of key `key`) holds `name` from now on: `NAME_OK` and its port, or why not. A name the key holds is
    /// taken from the tab that held it before (the same host, connected again).
    pub fn claim(&self, key: &[u8; 32], name: &str, host: &Arc<Host>) -> (u8, u16) {
        if !valid(name) {
            return (NAME_INVALID, 0);
        }
        let mut inner = self.inner.lock().unwrap();
        let key = hex(key);
        let port = match inner.saved.names.get_mut(name) {
            None => return (NAME_INVALID, 0),
            Some(e) if e.key != key => return (NAME_TAKEN, 0),
            Some(e) => {
                e.used = now();
                e.port
            }
        };
        // (a name kept from when the range had no port free gets one now, if it can)
        let port = match port {
            0 => match inner.free_port(&self.range) {
                Some(p) => {
                    inner.saved.names.get_mut(name).unwrap().port = p;
                    inner.ports.insert(p, name.to_owned());
                    p
                }
                None => 0,
            },
            p => p,
        };
        if let Some(before) = inner.online.insert(name.to_owned(), host.clone())
            && !Arc::ptr_eq(&before, host)
        {
            before.lost(name);
        }
        self.save(&inner);
        (NAME_OK, port)
    }

    /// A new name for key `key`, held by `host`, and its port; None: the key holds as many as it may, or no port is
    /// free.
    pub fn create(&self, key: &[u8; 32], host: &Arc<Host>) -> Option<(String, u16)> {
        let mut inner = self.inner.lock().unwrap();
        let key = hex(key);
        if inner.saved.names.values().filter(|e| e.key == key).count() >= NAMES_PER_KEY {
            return None;
        }
        let port = inner.free_port(&self.range)?;
        let name = loop {
            let n: String = (0..LENGTH)
                .map(|_| LETTERS[rand::random_range(0..LETTERS.len())] as char)
                .collect();
            if valid(&n) && !inner.saved.names.contains_key(&n) {
                break n;
            }
        };
        let t = now();
        inner.saved.names.insert(
            name.clone(),
            Entry {
                key,
                created: t,
                used: t,
                port,
            },
        );
        inner.ports.insert(port, name.clone());
        inner.online.insert(name.clone(), host.clone());
        self.save(&inner);
        Some((name, port))
    }

    /// `host` holds `name` no more (if it held it): the name is offline.
    pub fn let_go(&self, name: &str, host: &Arc<Host>) {
        let mut inner = self.inner.lock().unwrap();
        if inner.online.get(name).is_some_and(|h| Arc::ptr_eq(h, host)) {
            inner.online.remove(name);
        }
    }

    /// `host` is gone: the names it held are offline.
    pub fn release(&self, host: &Arc<Host>) {
        let mut inner = self.inner.lock().unwrap();
        inner.online.retain(|_, h| !Arc::ptr_eq(h, host));
    }

    /// The name that has `port`, and where it stands.
    pub fn lookup_port(&self, port: u16) -> Option<(String, Lookup)> {
        let name = self.inner.lock().unwrap().ports.get(&port).cloned()?;
        let at = self.lookup(&name);
        Some((name, at))
    }

    pub fn lookup(&self, name: &str) -> Lookup {
        let inner = self.inner.lock().unwrap();
        if let Some(h) = inner.online.get(name) {
            return Lookup::Online(h.clone());
        }
        if inner.saved.names.contains_key(name) {
            Lookup::Offline
        } else {
            Lookup::Unknown
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_is_its_keys_and_comes_back_to_it() {
        let r = Registry::open(None, 34200..=34299).unwrap();
        let (a, b) = (Host::for_tests(), Host::for_tests());
        let (name, port) = r.create(&[1; 32], &a).unwrap();
        assert!(valid(&name) && name.len() == LENGTH);
        assert!((34200..=34299).contains(&port));
        assert!(matches!(r.lookup(&name), Lookup::Online(h) if Arc::ptr_eq(&h, &a)));
        assert!(
            matches!(r.lookup_port(port), Some((n, Lookup::Online(h))) if n == name && Arc::ptr_eq(&h, &a))
        );
        assert!(r.lookup_port(34199).is_none());
        assert_eq!(r.claim(&[2; 32], &name, &b).0, NAME_TAKEN, "another key");
        assert_eq!(r.claim(&[1; 32], "nosuch", &b).0, NAME_INVALID);
        assert_eq!(r.claim(&[1; 32], "www", &b).0, NAME_INVALID);
        r.release(&a);
        assert!(matches!(r.lookup(&name), Lookup::Offline));
        assert!(matches!(r.lookup_port(port), Some((_, Lookup::Offline))));
        assert_eq!(
            r.claim(&[1; 32], &name, &b),
            (NAME_OK, port),
            "the same key, from another tab: the same port"
        );
        assert!(matches!(r.lookup(&name), Lookup::Online(h) if Arc::ptr_eq(&h, &b)));
        assert!(matches!(r.lookup("zzzzzz"), Lookup::Unknown));
        r.let_go(&name, &a);
        assert!(
            matches!(r.lookup(&name), Lookup::Online(h) if Arc::ptr_eq(&h, &b)),
            "not a's to let go"
        );
        r.let_go(&name, &b);
        assert!(matches!(r.lookup(&name), Lookup::Offline));
    }

    #[test]
    fn names_unused_for_90_days_are_given_back() {
        let r = Registry::open(None, 34200..=34299).unwrap();
        let h = Host::for_tests();
        let (held, _) = r.create(&[1; 32], &h).unwrap();
        let (idle, idle_port) = r.create(&[1; 32], &h).unwrap();
        r.release(&h);
        assert_eq!(r.claim(&[1; 32], &held, &h).0, NAME_OK);
        let later = now() + KEEP_SECONDS + 1;
        assert_eq!(r.give_back_unused(later), 1, "only the one no tab holds");
        assert!(matches!(r.lookup(&idle), Lookup::Unknown));
        assert!(r.lookup_port(idle_port).is_none(), "its port is free again");
        assert!(matches!(r.lookup(&held), Lookup::Online(_)));
    }

    #[test]
    fn a_key_holds_a_limited_number_of_names() {
        let r = Registry::open(None, 34200..=34299).unwrap();
        let h = Host::for_tests();
        for _ in 0..NAMES_PER_KEY {
            assert!(r.create(&[3; 32], &h).is_some());
        }
        assert!(r.create(&[3; 32], &h).is_none());
    }

    #[test]
    fn ports_are_each_names_own_and_run_out() {
        let r = Registry::open(None, 34200..=34202).unwrap();
        let h = Host::for_tests();
        let mut ports: Vec<u16> = (0..3).map(|_| r.create(&[4; 32], &h).unwrap().1).collect();
        ports.sort();
        assert_eq!(ports, vec![34200, 34201, 34202]);
        assert!(r.create(&[4; 32], &h).is_none(), "no port free");
    }

    #[test]
    fn kept_names_keep_their_ports_and_a_new_range_gives_new_ones() {
        let path =
            std::env::temp_dir().join(format!("bufferchest-names-{}.json", rand::random::<u32>()));
        let h = Host::for_tests();
        let (name, port) = {
            let r = Registry::open(Some(path.clone()), 34200..=34299).unwrap();
            r.create(&[5; 32], &h).unwrap()
        };
        {
            let r = Registry::open(Some(path.clone()), 34200..=34299).unwrap();
            assert_eq!(r.claim(&[5; 32], &name, &h), (NAME_OK, port));
        }
        let r = Registry::open(Some(path.clone()), 40000..=40000).unwrap();
        assert_eq!(r.claim(&[5; 32], &name, &h), (NAME_OK, 40000));
        let _ = std::fs::remove_file(path);
    }
}
