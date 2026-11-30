# The Phone scanner links through a public matchmaking service; scans go device to device

A phone can be a computer's scanner (a Phone scanner). Two web pages on two devices can't find each other on their own, and scanit has no server (ADR 0001), so when the phone scans the computer's one-time linking code, both pages contact PeerJS's free public server just long enough to exchange connection details. From then on, scans travel directly between the two devices, encrypted (WebRTC). So does the form each scan opens on the computer, when it's filled in on the phone. The service never sees a scan, a Kit or anything recorded; it needs no account or key; and if it's unreachable, linking a phone fails with a message while both devices go on working on their own.

## Considered Options

- **A helper program on the computer**, reached over the local Wi-Fi with no outside service: an install on every computer, and browsers block a secure page from talking to an insecure local one.
- **A cloud database (e.g. Firebase)** to relay scans: needs an account and keys, and the scans would pass through it.

## Consequences

- Linking needs internet on both devices; once linked, most networks keep the direct connection, but some strict networks (corporate or guest Wi-Fi) may block it, in which case the app says to put both devices on the same Wi-Fi.
- If the public service changes or withdraws free access, the Phone scanner stops working; nothing else does.
