# syntax=docker/dockerfile:1
# Buffer Chest's one disk image for every server: a Tidemark light machine's (its kernel is Tidemark's own: no
# kernel, no boot loader here). Debian 13 with systemd, the guest agent (the page writes the server's settings and runs
# commands through it), and Buffer Chest's scripts (rootfs/: install the Factorio headless server the settings name,
# run it on the machine's console). The server itself is not in the image: the guest downloads it from factorio.com.
# Derived from Shulker's image (github.com/MuNeNiCK/shulker, MIT OR Apache-2.0). Built by image/build.sh.

FROM debian:trixie AS system
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      systemd systemd-sysv systemd-resolved udev dbus iproute2 procps less \
      ca-certificates curl jq xz-utils util-linux qemu-guest-agent \
 && apt-get clean && rm -rf /var/lib/apt/lists/*

# The server runs as factorio; its files are in its home, /srv/bufferchest; what it downloads is kept in
# /var/cache/bufferchest
RUN useradd -r -m -d /srv/bufferchest -s /usr/sbin/nologin factorio \
 && install -d -o factorio -g factorio /var/cache/bufferchest \
 && install -d /etc/bufferchest
COPY rootfs/ /
RUN chmod 0755 /opt/bufferchest/bin/*

COPY <<EOF /etc/systemd/network/80-dhcp.network
[Match]
Name=en* eth*

[Network]
DHCP=ipv4
EOF
# (the kernel's messages stay in its log, dmesg: only its errors come to the console, which is the server's)
COPY <<"EOF" /etc/sysctl.d/20-quiet-console.conf
kernel.printk = 3 4 1 3
EOF
# (the kernel mounts the root read-only: systemd mounts it again as fstab says)
COPY <<EOF /etc/fstab
/dev/vda1 / ext4 defaults,noatime 0 0
EOF
# The machine's console is the server's (bufferchest.service): no login prompt on it. Nothing else runs at boot but
# the network and the guest agent: the page starts the server (systemctl start bufferchest) after writing its settings.
RUN systemctl enable systemd-networkd systemd-resolved \
 && systemctl mask serial-getty@hvc0.service getty@tty1.service \
 && systemctl disable apt-daily.timer apt-daily-upgrade.timer

# The disk: one partition, an ext4 file system of the system above, 16 GiB (sparse until written), as qcow2 with
# zstd-compressed clusters (Tidemark reads them).
FROM debian:trixie AS disk
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends e2fsprogs fdisk qemu-utils \
 && apt-get clean && rm -rf /var/lib/apt/lists/*
COPY --from=system / /rootfs
# (Docker puts its own over these three while the system is built)
RUN echo bufferchest > /rootfs/etc/hostname \
 && printf '127.0.0.1 localhost\n127.0.1.1 bufferchest\n' > /rootfs/etc/hosts \
 && ln -sf ../run/systemd/resolve/stub-resolv.conf /rootfs/etc/resolv.conf
RUN truncate -s 16G /disk.raw \
 && echo 'start=2048, type=83' | sfdisk -q --label dos /disk.raw \
 && mkfs.ext4 -q -L root -d /rootfs -E offset=1048576 /disk.raw $(( 16 * 1024 * 1024 - 1024 ))k \
 && qemu-img convert -c -o compression_type=zstd -O qcow2 /disk.raw /bufferchest-x86_64.qcow2 \
 && rm /disk.raw

FROM scratch
COPY --from=disk /bufferchest-x86_64.qcow2 /
