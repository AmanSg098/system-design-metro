window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "security",
  order: 10,
  title: "Security",
  tagline: "Security as a design property: identity and access, encryption and secrets, API attack surfaces, DDoS and abuse defence, privacy and tenant isolation.",
  lessons: [
    {
      id: "sec-authn-authz",
      title: "Authentication and authorization: sessions, JWTs, OAuth and access models",
      minutes: 18,
      level: "Intermediate",
      summary: "How systems prove who a caller is and decide what it may do: sessions vs tokens, JWT pitfalls, OAuth 2.0 with PKCE, OpenID Connect, and RBAC, ABAC and relationship-based access control.",
      body: `
<p>Almost every system design has a box labelled "auth", and almost every real breach goes through it. Two different questions hide behind that word. <strong>Authentication (authn)</strong> asks "who are you?" and is answered by proving possession of something: a password, a private key, a phone. <strong>Authorization (authz)</strong> asks "are you allowed to do this to that resource?" and is answered by policy. HTTP even separates them: <code>401 Unauthorized</code> really means "not authenticated", while <code>403 Forbidden</code> means "authenticated, but not allowed". Getting either wrong is serious; getting authorization wrong is the more common bug, because it has to be checked in every endpoint.</p>

<h3>Sessions and cookies vs tokens</h3>
<p>After a user logs in, you do not want them to send their password on every request. You give them a credential that stands for the login. There are two families.</p>
<ul>
<li><strong>Server-side sessions:</strong> the server generates a long random session ID (128+ bits), stores <code>session_id → user_id, expiry, roles</code> in a store such as Redis, and sends the ID in a cookie marked <code>HttpOnly; Secure; SameSite=Lax</code>. Every request looks the session up. Revocation is instant (delete the row) and the cookie is tiny, but every request needs a store lookup, and the store must be highly available.</li>
<li><strong>Self-contained tokens</strong> (usually JWTs): the server signs a token containing the claims (<code>user_id</code>, roles, expiry). Any service with the verification key can check it locally with no lookup, which suits microservices and third-party APIs. The price is that a signed token stays valid until it expires, even if the user logs out or is fired.</li>
</ul>
<table>
<thead><tr><th>Aspect</th><th>Server-side session</th><th>Signed token (JWT)</th></tr></thead>
<tbody>
<tr><td>Validation</td><td>Store lookup per request (about 1 ms with Redis)</td><td>Local signature check (microseconds)</td></tr>
<tr><td>Revocation</td><td>Immediate</td><td>Hard: wait for expiry or maintain a denylist</td></tr>
<tr><td>Size on the wire</td><td>About 32 bytes</td><td>Often 500 bytes to several KB</td></tr>
<tr><td>Best for</td><td>First-party web apps</td><td>APIs, mobile, service-to-service, federated identity</td></tr>
</tbody>
</table>

<h3>JWT structure and pitfalls</h3>
<p>A JSON Web Token is three base64url-encoded parts joined by dots: <code>header.payload.signature</code>. The signature covers the first two parts. A JWT is <strong>signed, not encrypted</strong>: anyone holding it can read the payload, so never put secrets or sensitive personal data in it.</p>
<pre><code data-lang="json">// header
{"alg": "RS256", "typ": "JWT", "kid": "2026-03-key-1"}
// payload (claims)
{"iss": "https://auth.example.com", "sub": "user_8812", "aud": "orders-api",
 "iat": 1773500000, "exp": 1773500900, "scope": "orders:read orders:write",
 "jti": "b7e1c2"}
// signature = RSASSA(SHA-256, base64url(header) + "." + base64url(payload), private key)
</code></pre>
<ul>
<li><strong><code>alg: none</code> and algorithm confusion:</strong> early libraries trusted the header's <code>alg</code>. An attacker set it to <code>none</code> (no signature) or switched RS256 to HS256 so the server verified an HMAC using its <em>public</em> key as the secret. Always pin the expected algorithm on the server.</li>
<li><strong>Revocation:</strong> keep access tokens short-lived (5 to 15 minutes) and, if you must kill tokens early, check the <code>jti</code> against a small denylist cache.</li>
<li><strong>Validate every claim:</strong> signature, <code>exp</code>, <code>iss</code> and <code>aud</code>. A token minted for one API must not be accepted by another.</li>
<li><strong>Size:</strong> stuffing permissions into the token bloats every request, and cookies are limited to about 4 KB.</li>
<li><strong>Storage in browsers:</strong> tokens in <code>localStorage</code> can be stolen by any XSS. HttpOnly cookies cannot be read by script (but then you need CSRF protection; see the API security lesson).</li>
</ul>
<pre><code data-lang="python">import jwt  # PyJWT

def verify(token: str, jwks_client) -&gt; dict:
    key = jwks_client.get_signing_key_from_jwt(token).key   # chosen by "kid"
    return jwt.decode(
        token, key,
        algorithms=["RS256"],          # pin: never trust the header's alg
        audience="orders-api",
        issuer="https://auth.example.com",
        options={"require": ["exp", "iss", "aud", "sub"]},
        leeway=30,                     # tolerate 30 s of clock skew
    )
</code></pre>

<h3>Access tokens and refresh tokens</h3>
<p>Short-lived tokens limit damage but would force constant re-login. The fix is a pair: a short-lived <strong>access token</strong> (minutes) sent to APIs, and a long-lived <strong>refresh token</strong> (days to months) sent only to the authorization server to get new access tokens. The refresh token is a stateful credential the server can revoke, so logout and "sign out of all devices" work within one access-token lifetime. Use <strong>refresh token rotation</strong>: each use returns a new refresh token and invalidates the old one; if an old one is ever presented again, assume theft and revoke the whole family.</p>

<h3>OAuth 2.0 authorization code flow with PKCE</h3>
<p><strong>OAuth 2.0</strong> is a <em>delegation</em> protocol: it lets a user grant an application limited access (scopes) to their resources on another service without sharing their password. The roles are the resource owner (user), the client (the app), the authorization server (issues tokens) and the resource server (the API). The recommended flow is the <strong>authorization code flow with PKCE</strong> (Proof Key for Code Exchange): the OAuth 2.0 Security Best Current Practice (RFC 9700, 2025) requires PKCE for public clients such as browser and mobile apps and recommends it for confidential server-side clients too, and the OAuth 2.1 draft makes it the default for all clients. The older implicit flow, which returned tokens in the URL, and the resource owner password grant are deprecated and dropped from OAuth 2.1.</p>
<pre class="diagram">
 User/Browser       Client app            Auth server        API
      │                 │                      │              │
      │ click "Login"   │                      │              │
      │────────────────▶│ verifier = random    │              │
      │                 │ challenge =          │              │
      │                 │  SHA256(verifier)    │              │
      │◀── 302 /authorize?client_id,redirect_uri,scope,       │
      │        state,code_challenge ──────────▶│              │
      │ log in + consent ─────────────────────▶│              │
      │◀── 302 redirect_uri?code=abc&amp;state ───│              │
      │────────────────▶│                      │              │
      │                 │ POST /token          │              │
      │                 │ code + verifier ────▶│ hash(verifier)
      │                 │                      │ == challenge?│
      │                 │◀─ access, refresh,   │              │
      │                 │   id_token (OIDC)    │              │
      │                 │ GET /orders  Bearer access ────────▶│
</pre>
<p class="caption">PKCE binds the code to the client that started the flow, so an intercepted code is useless without the secret verifier.</p>
<p>Why each piece exists: the <code>state</code> parameter defeats CSRF on the redirect; the short-lived one-time <code>code</code> keeps tokens out of browser history; PKCE prevents a malicious app or intercepting party that steals the code from exchanging it, because only the original client knows the verifier. Confidential server-side clients additionally authenticate with a client secret.</p>

<h3>OpenID Connect, SSO and SAML</h3>
<p>OAuth answers "may this app access the API?", not "who is the user?". <strong>OpenID Connect (OIDC)</strong> is a thin identity layer on top: requesting the <code>openid</code> scope makes the authorization server also return an <strong>ID token</strong>, a JWT with <code>sub</code> (stable user ID), <code>iss</code>, <code>aud</code> (your client ID), <code>exp</code> and a <code>nonce</code> to prevent replay. "Sign in with Google" is OIDC. <strong>Single sign-on (SSO)</strong> lets one login at an identity provider (Okta, Microsoft Entra ID, Google Workspace) cover many applications. Enterprises still widely use <strong>SAML 2.0</strong>, an older XML-based protocol with the same idea (signed assertions from the IdP); B2B products usually must support both SAML and OIDC.</p>

<h3>Authorization models: RBAC, ABAC, ReBAC</h3>
<table>
<thead><tr><th>Model</th><th>Decision based on</th><th>Example rule</th><th>Fits</th></tr></thead>
<tbody>
<tr><td>RBAC (role-based)</td><td>User's roles</td><td>"billing_admin may refund invoices"</td><td>Internal tools, simple SaaS; can explode into hundreds of roles</td></tr>
<tr><td>ABAC (attribute-based)</td><td>Attributes of user, resource, action, environment</td><td>"managers may approve expenses under 5,000 in their own department during business hours"</td><td>Fine-grained, policy engines (OPA, Cedar)</td></tr>
<tr><td>ReBAC (relationship-based)</td><td>Graph of relationships between users and objects</td><td>"viewer of a doc = viewer of its folder or member of a group with access"</td><td>Sharing models like Google Drive, GitHub, Notion</td></tr>
</tbody>
</table>
<p>Google's <strong>Zanzibar</strong> paper (2019) describes the ReBAC system behind Drive, YouTube and others, storing relationship tuples and answering "check" queries with low latency at very large scale. Open-source descendants include SpiceDB and OpenFGA.</p>
<pre><code data-lang="text"># Zanzibar-style relation tuples:  object#relation@subject
doc:q3-plan#owner@user:alice
doc:q3-plan#parent@folder:finance
folder:finance#viewer@group:finance#member
group:finance#member@user:bob

# Schema rule: doc viewer = direct viewer OR owner OR viewer of parent folder
# check(doc:q3-plan, viewer, user:bob)
#   → doc parent is folder:finance → its viewers include group:finance#member
#   → bob is a member  ⇒  ALLOWED
</code></pre>

<h3>API keys and service-to-service authentication</h3>
<p><strong>API keys</strong> identify a calling <em>application or account</em>, not a person. Treat them like passwords: show the full key once, store only a hash (plus a short non-secret prefix such as <code>sk_live_ab12</code> for lookup and display), attach scopes and per-key rate limits, and support rotation with two keys valid at once. For <strong>service-to-service</strong> calls inside your platform, avoid long-lived shared secrets: use <strong>mTLS</strong> with workload identities (for example SPIFFE IDs issued by a service mesh, see Architecture: service discovery and mesh), or short-lived signed tokens from a cloud workload identity, and authorize on the calling service's identity ("only billing-svc may call POST /refunds").</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> say where authentication terminates (usually the API gateway validates the token and forwards a verified identity) and where authorization happens (in each service, close to the data, because only the service knows who owns object 123). Then mention short-lived access tokens plus revocable refresh tokens.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> checking authentication but not object-level authorization. "The user is logged in" does not mean "the user owns invoice 123". This is the number one API vulnerability, covered in the API security lesson.</p>
</div>
`,
      takeaways: [
        "Authentication proves identity (401 when missing) and authorization decides permission per action and resource (403 when denied).",
        "Server-side sessions revoke instantly but need a lookup; signed JWTs verify locally but stay valid until expiry, so keep them short-lived.",
        "Pin the JWT algorithm and validate signature, exp, iss and aud; JWT payloads are readable, so never put secrets in them.",
        "Use short access tokens with rotating, revocable refresh tokens, and the authorization code flow with PKCE for all clients (mandatory for browser and mobile apps); the implicit flow is deprecated.",
        "OIDC adds an ID token for identity on top of OAuth delegation; SAML remains common for enterprise SSO.",
        "RBAC suits simple role structures, ABAC adds attribute policies, and ReBAC (Zanzibar) models sharing graphs."
      ],
      quiz: [
        { q: "A server reads the alg field from an incoming JWT header and uses it to choose the verification method. What attack does this enable?", options: ["Replay of expired tokens", "Algorithm confusion, such as alg none or verifying HS256 with the public key as the HMAC secret", "Session fixation", "Clickjacking"], answer: 1,
          explain: "The attacker controls the header, so trusting its alg lets them pick a weaker or absent check. Servers must pin the expected algorithm." },
        { q: "What does PKCE protect against in the authorization code flow?", options: ["An intercepted authorization code being exchanged for tokens by someone who is not the original client", "Weak user passwords", "XSS on the resource server", "Token size growth"], answer: 0,
          explain: "Only the client that created the random code verifier can complete the token exchange, so a stolen code alone is useless." },
        { q: "You must be able to cut off a fired employee's API access within a minute. Which design fits best?", options: ["JWT access tokens valid for 24 hours", "API keys that never expire", "Long-lived JWTs with all permissions embedded", "Server-side sessions, or access tokens of about a minute backed by revocable refresh tokens"], answer: 3,
          explain: "Revocation needs state. Sessions revoke immediately; very short access tokens limit exposure to their lifetime once the refresh token is revoked." },
        { q: "A document editor lets users share files and folders with people and groups, with permissions inherited from folders. Which authorization model fits most naturally?", options: ["Pure RBAC with global roles", "ACL-free open access", "Relationship-based access control (Zanzibar-style)", "IP allowlisting"], answer: 2,
          explain: "Access derives from relationships (owner, parent folder, group membership), which ReBAC expresses directly. Global roles cannot capture per-object sharing." }
      ],
      reading: [
        "RFC 6749 'The OAuth 2.0 Authorization Framework' and RFC 7636 'Proof Key for Code Exchange'",
        "RFC 9700 'Best Current Practice for OAuth 2.0 Security' (2025)",
        "Zanzibar: Google's Consistent, Global Authorization System (USENIX ATC 2019)",
        "OWASP Authentication and Session Management Cheat Sheets"
      ]
    },
    {
      id: "sec-encryption",
      title: "Encryption, hashing, password storage and secrets",
      minutes: 17,
      level: "Intermediate",
      summary: "TLS and mTLS in transit, encryption at rest with envelope encryption and KMS, key rotation, hashing vs encryption, safe password storage, HMAC request signing and secrets management.",
      body: `
<p>Cryptography in system design is mostly about using a small number of well-tested building blocks correctly, not inventing anything. The questions you must answer are practical: which data is protected from whom, where the keys live, who can use them, how they rotate, and what happens when one leaks. This lesson covers the patterns that show up in nearly every production system: TLS everywhere, envelope encryption with a key management service (KMS), correct password hashing, signed requests, and keeping secrets out of code.</p>

<h3>Encryption in transit: TLS and mTLS</h3>
<p><strong>TLS</strong> gives three properties to a connection: <em>confidentiality</em> (nobody on the path can read it), <em>integrity</em> (nobody can modify it undetected) and <em>server authentication</em> (the certificate, signed by a trusted certificate authority, proves you reached the real <code>api.example.com</code>). TLS 1.3 completes the handshake in one round trip, uses ephemeral Diffie-Hellman key exchange so that stealing the server's private key later cannot decrypt recorded traffic (<em>forward secrecy</em>), and removes many legacy weak ciphers. The networking module covers the handshake in detail.</p>
<p>In <strong>mutual TLS (mTLS)</strong> the client also presents a certificate, so both sides are authenticated. It is the standard way to authenticate services inside a zero-trust network, typically automated by a service mesh that issues short-lived certificates (hours) to every workload and rotates them automatically. Do not stop TLS at the load balancer and send plaintext inside the data centre "because it is internal": internal networks get breached, and regulators and auditors increasingly expect encryption on every hop.</p>

<h3>Encryption at rest: what each layer protects against</h3>
<table>
<thead><tr><th>Layer</th><th>Example</th><th>Protects against</th><th>Does not protect against</th></tr></thead>
<tbody>
<tr><td>Disk / volume</td><td>Cloud volume encryption, LUKS</td><td>Stolen or decommissioned physical disks</td><td>Anyone who can query the running database</td></tr>
<tr><td>Database (TDE)</td><td>Transparent data encryption of data files and backups</td><td>Stolen files and backup media</td><td>SQL injection, compromised app credentials</td></tr>
<tr><td>Application / field-level</td><td>App encrypts SSN or card fields before writing</td><td>DB admins, leaked DB dumps, over-broad queries</td><td>A compromised application that holds key access</td></tr>
</tbody>
</table>
<p>Turning on storage encryption is cheap and expected, but it is a low bar: the database decrypts transparently for anyone who can log in. Field-level encryption protects the most sensitive columns even from people and systems with database access, at the cost of losing indexing and range queries on those fields (a common workaround is storing a keyed hash alongside for equality lookup).</p>

<h3>Envelope encryption with a KMS</h3>
<p>You want keys stored in hardware security modules (HSMs) that never export them, access-controlled and audited. But you cannot send gigabytes through a KMS: calls take milliseconds, are rate-limited, and typically accept only small payloads (a few KB). <strong>Envelope encryption</strong> solves this with two levels of keys:</p>
<ul>
<li>A <strong>key encryption key (KEK)</strong>, also called the root or master key, lives inside the KMS and never leaves it.</li>
<li>A <strong>data encryption key (DEK)</strong> is generated per object, file or tenant and used locally with a fast symmetric cipher (AES-256-GCM). The DEK is stored next to the data, <em>encrypted by the KEK</em>.</li>
</ul>
<pre class="diagram">
 ENCRYPT                                   ┌────────────────────┐
 App ── GenerateDataKey(KEK id) ─────────▶ │ KMS / HSM          │
     ◀── plaintext DEK + DEK encrypted ─── │ KEK never leaves   │
         under KEK                         └────────────────────┘
     AES-256-GCM(data, plaintext DEK) → ciphertext
     store: [ encrypted DEK | nonce | ciphertext ]
     wipe plaintext DEK from memory

 DECRYPT
 App ── Decrypt(encrypted DEK) ──────────▶ KMS  (IAM check + audit log)
     ◀── plaintext DEK
     AES-256-GCM-decrypt(ciphertext, DEK) → data
</pre>
<p class="caption">Only small DEKs travel to the KMS; bulk data is encrypted locally, and every unwrap is authorised and logged.</p>
<p>Benefits: bulk crypto runs at local speed; compromise of one DEK exposes only one object; every decrypt is an auditable, permission-checked KMS call; and rotating the KEK only requires re-wrapping the small DEKs, not re-encrypting petabytes. Cloud object storage and managed databases use this pattern internally, and you can cache unwrapped DEKs briefly to cut KMS calls.</p>

<h3>Key rotation</h3>
<p>Rotate keys on a schedule (for example yearly for KEKs) and immediately on suspected compromise. KMS services keep old key versions available for decryption while new encryptions use the newest version; each ciphertext records the key version used. For data keys, rotation usually means: new writes use a new DEK, and a background job re-encrypts old data if policy requires it. Design for rotation from day one: if the key ID is not stored with the ciphertext, you cannot rotate without guesswork.</p>

<h3>Hashing vs encryption vs encoding</h3>
<table>
<thead><tr><th>Operation</th><th>Reversible?</th><th>Key?</th><th>Use for</th></tr></thead>
<tbody>
<tr><td>Encoding (base64, hex)</td><td>Yes, by anyone</td><td>No</td><td>Transport formatting only; zero security</td></tr>
<tr><td>Encryption (AES-GCM, RSA)</td><td>Yes, with the key</td><td>Yes</td><td>Data you must read back later</td></tr>
<tr><td>Cryptographic hash (SHA-256)</td><td>No</td><td>No</td><td>Integrity checks, fingerprints, content addressing</td></tr>
<tr><td>MAC (HMAC-SHA256)</td><td>No</td><td>Yes</td><td>Proving a message came from a key holder and was not altered</td></tr>
<tr><td>Password hash (Argon2id, bcrypt)</td><td>No; deliberately slow</td><td>No (salt; optional pepper)</td><td>Storing passwords</td></tr>
</tbody>
</table>

<h3>Password storage: slow, salted, and peppered</h3>
<p>Never store passwords encrypted (whoever gets the key gets them all) or with a fast hash. General-purpose hashes are designed to be fast; a single modern GPU computes on the order of ten billion SHA-256 hashes per second. Password hashing functions are deliberately slow and memory-hard so that each guess is expensive.</p>
<ul>
<li><strong>Argon2id</strong>: the current first choice (OWASP suggests, as a minimum, about 19 MiB of memory, 2 iterations, parallelism 1).</li>
<li><strong>scrypt</strong>: memory-hard, a good alternative.</li>
<li><strong>bcrypt</strong>: widely available and fine with a cost factor of 10 or more; note it only uses the first 72 bytes of input.</li>
<li><strong>Salt:</strong> a unique random value per user stored with the hash, so identical passwords hash differently and precomputed rainbow tables are useless. Libraries do this automatically.</li>
<li><strong>Pepper:</strong> an extra secret, kept in a KMS or secrets manager rather than the database, combined in (for example as an HMAC key). A stolen database alone then cannot be cracked at all.</li>
</ul>
<div class="callout example">
<p><strong>Worked example:</strong> a leaked table of 8-character passwords using lowercase letters and digits: 36<sup>8</sup> ≈ 2.8 × 10<sup>12</sup> combinations.</p>
<ul>
<li>Unsalted SHA-256 at about 10 billion guesses per second on one GPU: 2.8 × 10<sup>12</sup> / 10<sup>10</sup> ≈ 280 seconds to try every password, for every user at once.</li>
<li>bcrypt at cost 12, roughly a thousand or so guesses per second per GPU: 2.8 × 10<sup>12</sup> / 10<sup>3</sup> ≈ 2.8 × 10<sup>9</sup> seconds, close to 90 years per user, because salts force a separate attack per user.</li>
</ul>
<p>The login cost for you: one hash of roughly 100 to 250 ms per login, which is acceptable. Tune the cost so a hash takes about that long on your hardware, and rate-limit login attempts so this does not become a DoS vector.</p>
</div>

<h3>HMAC request signing</h3>
<p>Bearer tokens can be replayed by anyone who captures them. <strong>Request signing</strong> proves possession of a secret without sending it: the client computes an HMAC over the method, path, a timestamp and a hash of the body; the server recomputes it with the same shared secret and compares in constant time. AWS Signature Version 4 works this way, and so do webhook signatures from payment providers.</p>
<pre><code data-lang="python">import hashlib, hmac, time

def sign(secret: bytes, method: str, path: str, body: bytes, ts: int) -&gt; str:
    body_hash = hashlib.sha256(body).hexdigest()
    canonical = "\\n".join([method, path, str(ts), body_hash])
    return hmac.new(secret, canonical.encode(), hashlib.sha256).hexdigest()

def verify(secret, method, path, body, ts, signature, max_skew=300) -&gt; bool:
    if abs(time.time() - ts) &gt; max_skew:        # reject replays older than 5 min
        return False
    expected = sign(secret, method, path, body, ts)
    return hmac.compare_digest(expected, signature)  # constant-time compare
</code></pre>
<p>The timestamp window blocks replays of old requests; adding a nonce stored for the window blocks replays within it. Constant-time comparison prevents timing attacks that recover the signature byte by byte.</p>

<h3>Secrets management</h3>
<p>Secrets (database passwords, API keys, signing keys) leak most often through source code, container images, CI logs and environment dumps. Automated scanners find keys pushed to public repositories within minutes. Practices:</p>
<ul>
<li>Store secrets in a dedicated manager: HashiCorp Vault, AWS Secrets Manager, Google Secret Manager or Azure Key Vault. Encrypted, access-controlled per service, and every read is audited.</li>
<li>Applications authenticate to the manager with their <strong>workload identity</strong> (cloud IAM role, Kubernetes service account), so there is no "secret zero" baked into the image.</li>
<li>Prefer <strong>dynamic, short-lived secrets</strong>: Vault can create a database user with a 1-hour TTL on request and delete it afterwards, so a leaked credential expires on its own.</li>
<li>Automate rotation and make applications reload secrets without restarts.</li>
<li>Run secret scanning in CI and pre-commit hooks; if a secret is committed, <em>rotate it</em>. Deleting the commit is not enough.</li>
</ul>

<div class="callout tip">
<p><strong>Interview tip:</strong> when you mention storing sensitive data, add one line on keys: "TLS everywhere with mTLS between services; sensitive columns field-encrypted with per-tenant DEKs wrapped by a KMS key; passwords with Argon2id; secrets pulled from a secrets manager via workload identity." It shows you think about key custody, not just "we encrypt it".</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> rolling your own crypto or using primitives wrongly: ECB mode, reusing a GCM nonce with the same key (which breaks both confidentiality and integrity), MD5 or SHA-1 for anything security-relevant, or comparing MACs with a normal string equality. Use high-level libraries (libsodium, Tink, your platform's KMS SDK).</p>
</div>
`,
      takeaways: [
        "TLS provides confidentiality, integrity and server authentication; mTLS adds client identity and is the norm between services.",
        "Disk and database encryption stop stolen media, while field-level encryption also protects data from people and systems with database access.",
        "Envelope encryption keeps the KEK inside a KMS and encrypts data locally with per-object DEKs, making rotation and auditing cheap.",
        "Hashing is one-way, encryption is reversible with a key, and encoding provides no security at all.",
        "Store passwords with Argon2id, scrypt or bcrypt plus per-user salts and optionally a pepper kept outside the database.",
        "Keep secrets in a secrets manager accessed by workload identity, prefer short-lived dynamic credentials, and rotate anything that leaks."
      ],
      quiz: [
        { q: "Why do systems use envelope encryption instead of sending all data to the KMS for encryption?", options: ["The KMS cannot use AES", "Bulk data is encrypted locally with a data key, while the KMS only wraps small keys, avoiding latency, size and rate limits", "Envelope encryption needs no keys", "It makes ciphertext smaller"], answer: 1,
          explain: "KMS calls are slow, rate-limited and size-limited. Local DEKs give fast bulk encryption while the KEK stays protected and auditable inside the KMS." },
        { q: "A team stores passwords as SHA-256(salt + password). What is the main weakness?", options: ["SHA-256 is reversible", "Salts make passwords easier to crack", "SHA-256 is fast, so attackers can try billions of guesses per second per GPU", "SHA-256 outputs are too long to store"], answer: 2,
          explain: "Salting stops rainbow tables but not brute force. Password hashes must be deliberately slow and memory-hard, like Argon2id or bcrypt." },
        { q: "Which protection does full-disk encryption on a database server provide?", options: ["Protection of data on stolen or discarded physical disks", "Protection against SQL injection", "Protection against a compromised application account", "Protection against database administrators reading data"], answer: 0,
          explain: "The running database decrypts transparently for any authorised query, so disk encryption only helps when the storage media themselves leave your control." },
        { q: "In an HMAC-signed API request, what is the purpose of including a timestamp in the signed string and rejecting old ones?", options: ["To make the signature shorter", "To encrypt the body", "To avoid needing a shared secret", "To stop captured requests from being replayed later"], answer: 3,
          explain: "Without a freshness check, an attacker could resend a captured valid request. A signed timestamp with a small window, plus a nonce, limits replay." }
      ],
      reading: [
        "Serious Cryptography by Jean-Philippe Aumasson",
        "OWASP Password Storage Cheat Sheet",
        "Security Engineering by Ross Anderson, chapters on cryptography and access control",
        "RFC 8446 'The Transport Layer Security (TLS) Protocol Version 1.3'"
      ]
    },
    {
      id: "sec-api-security",
      title: "API and web application security",
      minutes: 18,
      level: "Intermediate",
      summary: "The vulnerabilities that actually breach APIs (broken object-level authorization, injection, XSS, CSRF, SSRF), how CORS really works, and the defaults that close them: validation, least privilege, supply-chain hygiene and security headers.",
      body: `
<p>Most breaches do not involve breaking cryptography. They involve an API that returns someone else's data when you change a number in the URL, a query built by string concatenation, or a server that fetches any URL you hand it. These bugs are simple, which is why they are everywhere: they live in ordinary application code written under deadline. The OWASP API Security Top 10 (2023 edition) ranks the most common: broken object-level authorization, broken authentication, broken object property-level authorization (exposing or letting clients set fields they should not), unrestricted resource consumption, broken function-level authorization, unrestricted access to sensitive business flows, server-side request forgery, security misconfiguration, improper inventory management (forgotten old API versions), and unsafe consumption of third-party APIs. This lesson walks through the ones a designer must plan for.</p>

<h3>Broken object-level authorization (IDOR)</h3>
<p>The number one API risk. An endpoint authenticates the caller but never checks that the requested object belongs to them. This is also called an <strong>insecure direct object reference (IDOR)</strong>.</p>
<pre><code data-lang="http">GET /api/v1/invoices/10234 HTTP/1.1
Authorization: Bearer eyJ...   (token for user Alice)

HTTP/1.1 200 OK               ← Alice's invoice. Fine.

GET /api/v1/invoices/10235 HTTP/1.1
Authorization: Bearer eyJ...   (still Alice)

HTTP/1.1 200 OK               ← Bob's invoice. Breach.
</code></pre>
<p>An attacker scripts the IDs from 1 to 10 million and downloads every customer's invoices in an afternoon. Several large real-world data exposures have been exactly this. Fixes:</p>
<ul>
<li>Enforce ownership in the data access itself: <code>SELECT ... FROM invoices WHERE id = $1 AND account_id = $2</code>, where <code>account_id</code> comes from the verified token, never from the request body.</li>
<li>Centralise the check (a policy layer or repository method that always scopes by tenant) so a new endpoint cannot forget it, and add automated tests that call every endpoint as the wrong user.</li>
<li>Random, unguessable IDs (UUIDs) make enumeration harder but are <em>not</em> authorization: IDs leak through URLs, logs and shared links.</li>
<li>Return 404 rather than 403 for objects the caller may not see, to avoid confirming they exist.</li>
</ul>
<p>The sibling bug, <strong>broken function-level authorization</strong>, is a normal user calling an admin endpoint (<code>DELETE /api/users/7</code>) because the UI hid the button but the server never checked the role. And <strong>mass assignment</strong> is a client sending <code>{"name": "Eve", "role": "admin"}</code> to a profile update that blindly copies every field into the model: whitelist writable fields explicitly.</p>

<h3>Injection and the parameterised-query fix</h3>
<p>Injection happens when untrusted input is concatenated into something that gets interpreted: SQL, shell commands, LDAP filters, templates. The classic:</p>
<pre><code data-lang="python"># VULNERABLE: input becomes part of the SQL text
email = request.args["email"]          # attacker sends:  x' OR '1'='1
cur.execute("SELECT id, name FROM users WHERE email = '" + email + "'")
#  → SELECT id, name FROM users WHERE email = 'x' OR '1'='1'   (every row)

# SAFE: parameterised query; the driver sends the value separately from the SQL,
# so it can never change the query's structure
cur.execute("SELECT id, name FROM users WHERE email = %s", (email,))
</code></pre>
<p>Parameterisation (prepared statements, or ORM query builders) is the fix; escaping by hand is fragile. Identifiers like sort column names cannot be parameters, so map them through an allowlist (<code>{"newest": "created_at"}</code>). For shell commands, pass argument arrays rather than a command string, or avoid the shell entirely. Also run the database user with least privilege so a successful injection cannot <code>DROP</code> tables.</p>

<h3>Cross-site scripting (XSS) and output encoding</h3>
<p>XSS is injection into a web page: an attacker gets their JavaScript to run in another user's browser on your origin, where it can read data, act as the user, or steal tokens from <code>localStorage</code>. <em>Stored</em> XSS saves the payload (a comment containing a script tag) in your database; <em>reflected</em> XSS bounces it off a URL parameter; <em>DOM-based</em> XSS is client code writing untrusted data into the page via <code>innerHTML</code>.</p>
<ul>
<li><strong>Context-aware output encoding:</strong> encode data for where it lands (HTML body, attribute, JavaScript, URL). Modern frameworks (React, Angular, server templates with auto-escaping) do this by default; the danger is in escape hatches like <code>dangerouslySetInnerHTML</code>.</li>
<li><strong>Sanitise rich HTML</strong> with a proven library (e.g. DOMPurify) when users must submit markup.</li>
<li><strong>Content-Security-Policy</strong> restricts which scripts may run, so injected inline script is blocked even if encoding fails.</li>
<li><strong>HttpOnly cookies</strong> keep session tokens out of reach of script.</li>
</ul>

<h3>CSRF and SameSite cookies</h3>
<p>Browsers attach cookies to requests to a site no matter which site triggered the request. <strong>Cross-site request forgery</strong> abuses that: a malicious page auto-submits a form to <code>bank.example/transfer</code>, and the victim's session cookie rides along.</p>
<pre class="diagram">
  Victim browser (logged in to bank.example, cookie sid=abc)
        │
        │ 1. visits evil.example
        ▼
  ┌──────────────────┐   2. page auto-submits hidden form
  │  evil.example    │ ───────────────────────────────┐
  └──────────────────┘                                │
                                                      ▼
                          POST bank.example/transfer  to=attacker
                          Cookie: sid=abc  (attached by browser)
                                                      │
                          SameSite=Lax/Strict: cookie NOT sent
                          on cross-site POST → request rejected
</pre>
<p class="caption">CSRF works because cookies are ambient credentials; SameSite and CSRF tokens break the attack.</p>
<p>Defences: set session cookies explicitly with <code>SameSite=Lax</code> (blocks cookies on cross-site POSTs) or <code>Strict</code>; do not rely on browser defaults, because Chromium-based browsers treat a cookie without the attribute as Lax but Firefox and Safari do not; use anti-CSRF tokens (a random value in the page that the attacker's site cannot read) for state-changing requests; never change state on GET. APIs that authenticate with an <code>Authorization</code> header rather than cookies are not vulnerable to CSRF, because browsers do not add that header automatically.</p>

<h3>Server-side request forgery (SSRF)</h3>
<p>Any feature where your server fetches a user-supplied URL (link previews, webhooks, "import from URL", PDF rendering) can be aimed at your <em>internal</em> network. The prize is often the cloud metadata endpoint at <code>169.254.169.254</code>, which can return temporary credentials for the server's IAM role. The 2019 Capital One breach, affecting data on roughly 100 million people, involved SSRF against such an endpoint. Defences:</p>
<ul>
<li>Allowlist destinations where possible; otherwise resolve the hostname and block private, loopback, link-local and metadata ranges, and re-check after redirects (attackers use DNS rebinding and redirects to dodge naive checks).</li>
<li>Send outbound fetches through an egress proxy in an isolated network segment with no internal access.</li>
<li>Require session-token metadata access (AWS IMDSv2) and give servers minimal IAM permissions.</li>
</ul>

<h3>CORS: a relaxation of the same-origin policy, not a firewall</h3>
<p>The browser's <strong>same-origin policy</strong> stops script on <code>evil.example</code> from <em>reading</em> responses from <code>api.example</code>. <strong>CORS</strong> lets a server opt in to cross-origin reads by returning headers such as <code>Access-Control-Allow-Origin: https://app.example</code>. For non-simple requests (custom headers, JSON bodies, PUT/DELETE) the browser first sends an <code>OPTIONS</code> preflight and only proceeds if the server allows that origin, method and headers.</p>
<p>Key points: CORS is enforced by browsers only; curl and attackers' servers ignore it, so it is never a substitute for authentication. It is not a server-side protection either: simple cross-origin requests (such as a form POST) still reach your server and take effect, and CORS only stops the calling page from reading the response, so it does not prevent CSRF. Never reflect the request's <code>Origin</code> header back while also sending <code>Access-Control-Allow-Credentials: true</code>; that lets any website read authenticated responses. Use an explicit allowlist of origins.</p>

<h3>Validation, least privilege and supply chain</h3>
<ul>
<li><strong>Input validation:</strong> validate every request against a schema (types, lengths, ranges, enums) at the edge of the service, and reject rather than "fix" bad input. Cap sizes: body size, array lengths, page sizes, GraphQL query depth. Unbounded inputs are how resource-exhaustion attacks work.</li>
<li><strong>Least privilege:</strong> each service gets only the IAM permissions, database grants and network paths it needs. When one component is compromised, least privilege decides whether that is an incident or a catastrophe.</li>
<li><strong>Supply chain:</strong> a typical service pulls in hundreds of transitive dependencies. Log4Shell (2021) showed one logging library could expose a huge share of Java services; the 2024 xz-utils backdoor showed a patient attacker can become a trusted maintainer. Pin versions with lockfiles, scan dependencies (SCA) in CI, keep an SBOM so you can answer "are we affected?" in minutes, use private mirrors, watch for typosquatted package names, and sign and verify build artefacts.</li>
</ul>

<h3>Security headers</h3>
<table>
<thead><tr><th>Header</th><th>Example value</th><th>Protects against</th></tr></thead>
<tbody>
<tr><td>Strict-Transport-Security</td><td>max-age=31536000; includeSubDomains</td><td>Downgrade to HTTP and cookie theft on first plaintext request</td></tr>
<tr><td>Content-Security-Policy</td><td>default-src 'self'; script-src 'self'; frame-ancestors 'none'</td><td>XSS impact, unwanted script sources, clickjacking</td></tr>
<tr><td>X-Content-Type-Options</td><td>nosniff</td><td>Browsers MIME-sniffing an upload into executable script</td></tr>
<tr><td>X-Frame-Options</td><td>DENY</td><td>Clickjacking (older browsers; CSP frame-ancestors supersedes)</td></tr>
<tr><td>Referrer-Policy</td><td>strict-origin-when-cross-origin</td><td>Leaking tokens or paths in the Referer header</td></tr>
</tbody>
</table>

<div class="callout tip">
<p><strong>Interview tip:</strong> in any design with user-owned resources, state explicitly "every read and write is scoped by the authenticated account ID in the query, enforced in a shared data-access layer". If the design fetches URLs (webhooks, crawlers, previews), mention SSRF protection unprompted. Both are signals that you have shipped real APIs.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> forgotten API versions and environments. Attackers find <code>/api/v1</code> still running without the checks added in v2, or a staging host with production data. Keep an inventory of every exposed endpoint and decommission old ones.</p>
</div>
`,
      takeaways: [
        "Broken object-level authorization is the top API risk: scope every query by the caller's verified account, never trust IDs alone.",
        "Parameterised queries stop SQL injection; identifiers that cannot be parameters must go through an allowlist.",
        "Prevent XSS with context-aware output encoding, sanitisation of rich HTML, CSP and HttpOnly cookies.",
        "CSRF exploits ambient cookies; SameSite cookies, CSRF tokens and header-based tokens defeat it.",
        "SSRF turns URL-fetching features against internal services and cloud metadata, so allowlist, block private ranges and isolate egress.",
        "CORS only relaxes browser read restrictions; it is not access control, and reflecting any origin with credentials is a serious hole."
      ],
      quiz: [
        { q: "An API switches order IDs from sequential integers to random UUIDs. Does this fix broken object-level authorization?", options: ["Yes, UUIDs cannot be guessed so authorization is unnecessary", "Yes, if they are UUID version 4", "No, IDs still leak through links and logs; the server must check the caller owns the object", "No, because UUIDs are slower to index"], answer: 2,
          explain: "Unguessable IDs reduce enumeration but are not a permission check. Any leaked ID would still return another user's data." },
        { q: "Which change most directly prevents classic CSRF against a cookie-authenticated web app?", options: ["Setting session cookies to SameSite=Lax or Strict and requiring CSRF tokens on state-changing requests", "Enabling CORS for all origins", "Hashing passwords with bcrypt", "Using HTTPS only"], answer: 0,
          explain: "CSRF relies on the browser attaching cookies to cross-site requests. SameSite stops that and tokens prove the request came from your page. CORS for all origins would make things worse." },
        { q: "A link-preview feature fetches URLs submitted by users. What is the main additional risk to design for?", options: ["Clickjacking", "Rainbow table attacks", "Session fixation", "Server-side request forgery against internal services and the cloud metadata endpoint"], answer: 3,
          explain: "The server becomes a proxy into your network. Allowlists, private-range blocking after DNS resolution and redirects, and an isolated egress proxy limit it." },
        { q: "What does CORS actually control?", options: ["Whether servers accept requests from other servers", "Whether a browser lets script from one origin read responses from another origin", "Whether the request is encrypted", "Which users are authenticated"], answer: 1,
          explain: "CORS is a browser mechanism relaxing the same-origin policy for reads. Non-browser clients ignore it, so it never replaces authentication or authorization." }
      ],
      reading: [
        "OWASP API Security Top 10 (2023 edition)",
        "OWASP Cheat Sheet Series: SQL Injection Prevention, Cross Site Scripting Prevention, SSRF Prevention",
        "The Web Application Hacker's Handbook by Dafydd Stuttard and Marcus Pinto",
        "The Tangled Web by Michal Zalewski"
      ]
    },
    {
      id: "sec-ddos-abuse",
      title: "DDoS, bots and abuse defence",
      minutes: 16,
      level: "Advanced",
      summary: "The three kinds of denial-of-service attack, layered defences from anycast edges to rate limits and challenges, bot detection, credential stuffing defences, and a worked edge architecture.",
      body: `
<p>A public service is attacked constantly, mostly by automation. Some attacks try to knock you offline (<strong>distributed denial of service</strong>, DDoS); others use your service exactly as designed but at scale and with bad intent: logging in with stolen passwords, scraping prices, creating fake accounts, testing stolen cards. Neither can be fixed by a single component. Defence is layered, from networks that absorb terabits at the edge down to per-account limits deep in the application, and each layer is cheap at filtering a different kind of bad traffic.</p>

<h3>Three kinds of DDoS</h3>
<table>
<thead><tr><th>Type</th><th>Target</th><th>Examples</th><th>Measured in</th></tr></thead>
<tbody>
<tr><td>Volumetric (L3/L4)</td><td>Network bandwidth</td><td>UDP floods; reflection-amplification via open DNS, NTP or memcached servers</td><td>Bits per second (Gbps to Tbps)</td></tr>
<tr><td>Protocol / state exhaustion</td><td>Connection state in servers, firewalls, LBs</td><td>SYN floods, fragmented packets, TLS handshake floods</td><td>Packets per second</td></tr>
<tr><td>Application layer (L7)</td><td>Your code, database, expensive endpoints</td><td>HTTP floods, search or login endpoint hammering, HTTP/2 Rapid Reset</td><td>Requests per second</td></tr>
</tbody>
</table>
<p>Some public reference points: in 2018 GitHub withstood a memcached reflection attack of about 1.35 Tbps, where small spoofed requests triggered responses tens of thousands of times larger. In 2023 the HTTP/2 "Rapid Reset" technique, which opens and immediately cancels streams, produced application-layer attacks that Google reported peaked at about 398 million requests per second. Volumetric attacks are about overwhelming pipes; L7 attacks are about making each request expensive, and they can succeed with far less traffic. A few thousand requests per second against an uncached search endpoint that does a 200 ms database query can saturate a mid-sized database.</p>

<h3>Defence in layers</h3>
<ul>
<li><strong>Anycast and CDN absorption:</strong> large edge networks announce the same IP addresses from hundreds of locations, so attack traffic is split across the nearest points of presence, each with large capacity. Cached responses are served from the edge and never reach you (see Scaling: CDNs).</li>
<li><strong>Scrubbing:</strong> traffic is routed (via DNS or BGP) through scrubbing centres that drop malformed packets, spoofed sources and reflection traffic, and forward clean traffic to the origin.</li>
<li><strong>Protocol hardening:</strong> SYN cookies let a server handle SYN floods without keeping half-open connection state; connection limits and timeouts on proxies prevent slowloris-style attacks that hold connections open.</li>
<li><strong>Origin hiding:</strong> the origin only accepts traffic from the CDN's address ranges (or via an authenticated tunnel). Otherwise attackers simply bypass the edge by hitting the origin IP directly.</li>
<li><strong>WAF rules:</strong> a web application firewall blocks known attack signatures (SQL injection patterns), bad user agents, specific paths, countries or ASNs during an attack.</li>
<li><strong>Rate limiting:</strong> per IP, per API key, per account, per endpoint, using token buckets or sliding windows (see Architecture: rate limiting). Expensive endpoints get tighter limits.</li>
<li><strong>Challenges:</strong> when traffic looks suspicious, require a JavaScript challenge, a CAPTCHA, or a <strong>proof-of-work</strong> puzzle that costs the client some CPU. Trivial for one human, expensive for a bot making millions of requests.</li>
<li><strong>Graceful degradation:</strong> load shedding, serving stale cache, and disabling non-essential features keep the core alive if something gets through (see Architecture: resilience patterns).</li>
</ul>

<h3>Worked architecture: an edge defence</h3>
<pre class="diagram">
 Internet (users + bots + attack traffic)
     │
     ▼
 ┌────────────────────────────────────────────────────┐
 │ Anycast edge / CDN (hundreds of PoPs)              │
 │  L3/L4: absorb + scrub floods, SYN cookies         │
 │  TLS termination, HTTP/2 stream limits             │
 │  Cache static + cacheable API responses            │
 │  WAF rules · bot score · per-IP rate limits        │
 │  Challenge (JS / CAPTCHA / PoW) if score is bad    │
 └───────────────────────┬────────────────────────────┘
                         │ only edge IP ranges allowed
                         ▼
 ┌────────────────────────────────────────────────────┐
 │ Regional LB → API gateway                          │
 │  auth, per-key and per-account quotas              │
 │  request size limits, timeouts                     │
 └───────────────────────┬────────────────────────────┘
                         ▼
 ┌────────────────────────────────────────────────────┐
 │ Services: per-tenant concurrency limits,           │
 │ load shedding, cached fallbacks, fraud/risk engine │
 └────────────────────────────────────────────────────┘
</pre>
<p class="caption">Cheap, coarse filters sit at the edge where capacity is huge; precise, context-aware checks sit deeper where traffic is smaller.</p>
<div class="callout example">
<p><strong>Worked example:</strong> an L7 flood hits <code>/search</code> at 2 million requests per second from about 40,000 IP addresses, roughly 50 requests per second per IP. Normal users peak at about 2 requests per second on search.</p>
<ul>
<li>A per-IP limit of 10 requests per second at the edge blocks about 80% of attack traffic, leaving about 400,000 requests per second.</li>
<li>Bot scoring (TLS fingerprint and header order do not match the claimed browser) challenges most of the rest; headless clients that cannot solve the challenge never reach the origin.</li>
<li>Edge caching of popular queries for 30 seconds turns repeated identical attack queries into cache hits.</li>
<li>Whatever leaks through (say 20,000 requests per second) meets the gateway's per-endpoint concurrency cap and the search service's load shedder, which returns fast 503s instead of queueing, so the database stays healthy and logged-in users keep working.</li>
</ul>
<p>Note the attacker could spread across 400,000 IPs at 5 requests per second each, under the per-IP limit. That is why per-IP limits are only one signal among many.</p>
</div>

<h3>Bot detection</h3>
<p>Good bots (search crawlers, uptime monitors) identify themselves and can be verified by reverse DNS. Bad bots try to look human. Signals, usually combined into a score:</p>
<ul>
<li><strong>Network:</strong> IP reputation, data-centre ASNs, known proxy and residential-proxy networks, request rate.</li>
<li><strong>Client fingerprint:</strong> TLS handshake fingerprints (JA3/JA4), HTTP/2 settings and header order that do not match the claimed browser.</li>
<li><strong>Behaviour:</strong> no mouse or touch events, inhumanly regular timing, navigation straight to API endpoints without loading pages, impossible session paths.</li>
<li><strong>Device signals:</strong> browser fingerprinting, app attestation on mobile.</li>
</ul>
<p>Responses should be graduated: allow, log, slow down (tarpit), challenge, or block. Silent responses, such as returning plausible but useless data to scrapers, avoid tipping off attackers that they have been detected.</p>

<h3>Credential stuffing</h3>
<p>Billions of username and password pairs from past breaches circulate publicly. Because people reuse passwords, attackers replay them against your login at scale, often from huge residential-proxy pools so each IP makes only a few attempts. Defences:</p>
<ul>
<li>Rate-limit on several keys at once: per IP, per account (e.g. 5 failures per 15 minutes, then step-up challenge), per device fingerprint, and globally on the login failure ratio (a jump from 5% to 60% failed logins means an attack is under way).</li>
<li>Check new and existing passwords against known-breached lists. The Have I Been Pwned range API uses k-anonymity: you send only the first 5 characters of the SHA-1 hash, so the service never learns the password.</li>
<li>Offer and encourage MFA, ideally phishing-resistant passkeys (WebAuthn); require step-up MFA on risky logins (new device, new country).</li>
<li>Return the same error for "unknown user" and "wrong password", with similar timing, to prevent account enumeration.</li>
<li>Notify users of new-device logins so compromised accounts are noticed quickly.</li>
</ul>

<h3>Abuse and fraud signals</h3>
<p>Beyond login, abuse shows up as business-logic misuse: card testing (many small payments with different cards), fake sign-ups to farm referral bonuses, scalping limited inventory, spam, and scraping. Useful signals are <strong>velocity</strong> (actions per account, card, device, IP or email domain per hour), <strong>account age</strong>, mismatches (billing country vs IP country vs phone country), disposable email domains, and graph links between accounts sharing devices or payment instruments. These feed a risk engine (rules first, machine-learning models as volume grows) that returns allow, review, challenge or block. Keep humans in the loop for review queues and measure false positives: blocking real customers is a cost too.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> for any public endpoint, especially login, search and anything that sends SMS or email, say how you protect it: "edge rate limits and bot scoring, per-account limits at the gateway, CAPTCHA on suspicious patterns, and the expensive downstream work behind a queue with per-tenant quotas." SMS endpoints are a classic abuse target because attackers can run up your bill.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> relying on autoscaling as DDoS protection. Scaling out to absorb an L7 flood just converts the attack into a huge bill, and the database behind the app tier usually cannot scale as fast anyway. Filter first; set maximum scaling bounds and budget alerts.</p>
</div>
`,
      takeaways: [
        "Volumetric attacks fill bandwidth, protocol attacks exhaust connection state, and application-layer attacks make each request expensive.",
        "Absorb floods at an anycast edge or CDN with scrubbing, and only accept origin traffic from the edge so it cannot be bypassed.",
        "Layer WAF rules, multi-key rate limits, bot scoring and challenges, with coarse filters at the edge and precise checks deeper in.",
        "Credential stuffing is defeated by per-account and global failure-rate limits, breached-password checks and MFA, not per-IP limits alone.",
        "Fraud and abuse signals such as velocity, account age and geography mismatches feed a risk engine with graduated responses.",
        "Autoscaling is not DDoS protection; filter traffic first and cap scale to avoid turning an attack into a bill."
      ],
      quiz: [
        { q: "An attack sends 3,000 requests per second to an uncached search endpoint and the database melts, while bandwidth use is tiny. What kind of attack is this?", options: ["Volumetric", "Application-layer (L7)", "Reflection amplification", "SYN flood"], answer: 1,
          explain: "The damage comes from expensive work per request, not from traffic volume. L7 attacks need caching, rate limits, challenges and load shedding rather than more bandwidth." },
        { q: "Why must the origin only accept traffic from the CDN or scrubbing provider's address ranges?", options: ["It improves cache hit ratio", "It is required for TLS", "Otherwise attackers can discover the origin IP and bypass all edge protections", "It prevents SQL injection"], answer: 2,
          explain: "Edge defences only work if traffic must pass through the edge. A discoverable, open origin lets attackers hit it directly." },
        { q: "A credential-stuffing attack uses 500,000 residential IPs, each trying 2 logins per hour. Which defence is most effective?", options: ["Monitoring the global login failure ratio and requiring step-up challenges or MFA when it spikes, plus breached-password checks", "A per-IP limit of 10 logins per minute", "Blocking all data-centre ASNs", "Increasing bcrypt cost"], answer: 0,
          explain: "Per-IP limits never trigger at 2 attempts per hour. Aggregate signals across the whole login flow, breached-password checks and MFA address the distributed pattern." },
        { q: "What does a proof-of-work challenge achieve against bots?", options: ["It verifies the user's identity", "It encrypts traffic", "It blocks all automated clients permanently", "It makes each request cost the client CPU time, which is negligible for a human but expensive at bot scale"], answer: 3,
          explain: "Proof of work shifts cost onto the requester. It does not identify anyone or stop determined bots, but it makes mass requests economically painful." }
      ],
      reading: [
        "Cloudflare and Google Cloud public write-ups on the HTTP/2 Rapid Reset attack (2023)",
        "OWASP Automated Threats to Web Applications handbook",
        "OWASP Credential Stuffing Prevention Cheat Sheet",
        "Site Reliability Engineering (Google), ch. 21 'Handling Overload'"
      ]
    },
    {
      id: "sec-privacy-multitenancy",
      title: "Privacy, compliance and multi-tenant isolation",
      minutes: 17,
      level: "Advanced",
      summary: "How privacy law shapes architecture (PII classification, minimisation, erasure, residency, crypto-shredding) and how to isolate tenants in SaaS systems with silo, pool and bridge models, row-level security and audit logs.",
      body: `
<p>Privacy regulation has turned "where does this data live and how do we delete it?" from a legal question into a system design requirement. A single "delete my account" request under GDPR may need to reach a dozen databases, caches, search indexes, a data warehouse, log archives and backups, and you must be able to prove it happened. Meanwhile, most B2B software is <strong>multi-tenant</strong>: thousands of customer companies share the same infrastructure, and one tenant seeing another's data is an existential incident. This lesson covers how to design for both from the start, because retrofitting either is extremely expensive.</p>

<h3>Classify data before you design storage</h3>
<p><strong>Personally identifiable information (PII)</strong> is any data that identifies a person directly (name, email, phone, government ID) or indirectly in combination. The indirect part matters: Latanya Sweeney's well-known research estimated that ZIP code, birth date and sex alone uniquely identify roughly 87% of the US population. A typical classification scheme:</p>
<table>
<thead><tr><th>Class</th><th>Examples</th><th>Handling</th></tr></thead>
<tbody>
<tr><td>Public</td><td>Marketing pages, published prices</td><td>No restrictions</td></tr>
<tr><td>Internal</td><td>Service metrics, internal docs</td><td>Employees only</td></tr>
<tr><td>Confidential (PII)</td><td>Name, email, address, IP address, order history</td><td>Encrypted, access-logged, retention limits, erasure supported</td></tr>
<tr><td>Restricted (sensitive)</td><td>Passwords, card numbers, health data, government IDs, precise location</td><td>Field-level encryption or tokenisation, tightly limited access, separate stores, extra legal rules (PCI DSS, HIPAA)</td></tr>
</tbody>
</table>
<p>Tag schemas and topics with their classification so tooling can enforce rules automatically: block restricted fields from logs, require encryption, and generate the data map that compliance needs.</p>

<h3>Data minimisation: the safest data is data you never stored</h3>
<ul>
<li><strong>Collect less:</strong> do you need the full birth date, or just "over 18"? The full address, or the postcode for tax?</li>
<li><strong>Keep less:</strong> set retention periods per dataset (raw access logs 30 days, aggregated metrics 2 years) and enforce them with TTLs and lifecycle rules, not good intentions.</li>
<li><strong>Spread less:</strong> analytics rarely needs real identities. <strong>Pseudonymise</strong> (replace the user ID with a keyed hash) or <strong>tokenise</strong> (replace a card number with a random token whose mapping lives in one hardened vault). Payment systems tokenise cards so that most of the system is out of scope for PCI audits.</li>
</ul>

<h3>GDPR and CCPA concepts that change architecture</h3>
<p>The EU's GDPR and California's CCPA/CPRA differ in detail, but the design-relevant ideas overlap:</p>
<ul>
<li><strong>Lawful basis and purpose limitation:</strong> data collected for one purpose cannot be freely reused for another. Systems need consent and purpose flags that downstream consumers respect.</li>
<li><strong>Right of access and portability:</strong> export everything you hold about a user in a machine-readable format, which requires knowing where it all is.</li>
<li><strong>Right to erasure ("right to be forgotten"):</strong> delete personal data on request, without undue delay (GDPR requires a response within one month, extendable by two further months for complex or numerous requests), subject to legal retention exceptions such as invoices kept for tax.</li>
<li><strong>Right to opt out of sale/sharing</strong> (CCPA): flags that must propagate to ad and analytics pipelines.</li>
<li><strong>Data residency and transfer rules:</strong> some customers and laws require data to stay in a region (EU data in EU data centres).</li>
<li><strong>Breach notification:</strong> GDPR requires notifying the regulator within 72 hours of becoming aware of a qualifying breach, which needs audit logs good enough to know what was accessed.</li>
</ul>
<p>GDPR fines can reach 4% of global annual turnover or 20 million euros, whichever is higher, so these are hard requirements.</p>

<h3>Designing erasure: fan-out deletion and crypto-shredding</h3>
<p>Deletion is a distributed workflow. A common design: the account service records the request and publishes a <code>user.erasure_requested</code> event; every service that holds personal data subscribes, deletes or anonymises its copy, and reports completion; a tracker shows status and escalates stragglers before the deadline. Do not forget caches, search indexes, the data warehouse, object storage, third-party processors (email provider, CRM) and logs.</p>
<pre class="diagram">
 DELETE /me ─▶ ┌──────────────┐  user.erasure_requested
               │ Privacy svc  │ ─────────┬───────────┬──────────┐
               │ (tracker,    │          ▼           ▼          ▼
               │  deadline)   │    ┌─────────┐ ┌──────────┐ ┌────────┐
               └──────▲───────┘    │ Orders  │ │ Search   │ │ Ware-  │
                      │            │ anonym- │ │ delete   │ │ house  │
                      │            │ ise PII │ │ doc      │ │ purge  │
                      │ done acks  └────┬────┘ └────┬─────┘ └───┬────┘
                      └─────────────────┴───────────┴───────────┘
 Backups: cannot edit in place → crypto-shredding (delete user key)
</pre>
<p class="caption">Erasure is an event-driven workflow with tracked acknowledgements; backups are handled by destroying keys.</p>
<p><strong>Backups</strong> are the hard part: rewriting immutable, compressed backups to remove one user is impractical. Two accepted approaches:</p>
<ul>
<li><strong>Retention-based:</strong> backups expire within a documented period (say 35 days), restored backups are re-run through the deletion log before use, and the policy is disclosed.</li>
<li><strong>Crypto-shredding:</strong> encrypt each user's (or tenant's) personal data with its own data key (the envelope encryption pattern from the encryption lesson). To erase, delete that key. Every copy, in the primary database, replicas, backups and archives, becomes unreadable ciphertext at once. The cost is key management per user and losing the ability to query encrypted fields directly.</li>
</ul>
<p><strong>Residency</strong> is usually met by deploying regional <em>cells</em> or stacks (EU, US, APAC), pinning each tenant or user to a home region at sign-up, and routing by that home. Global services then must avoid copying personal data across regions, for example by keeping only opaque IDs in global indexes.</p>

<h3>Multi-tenancy isolation models</h3>
<table>
<thead><tr><th>Model</th><th>What is shared</th><th>Isolation</th><th>Cost and operations</th></tr></thead>
<tbody>
<tr><td>Silo</td><td>Nothing: database (often the whole stack or cloud account) per tenant</td><td>Strongest; easy per-tenant residency, keys, restores</td><td>Highest cost; thousands of databases to migrate and monitor</td></tr>
<tr><td>Bridge (hybrid)</td><td>Shared app tier; schema or database per tenant, or silo only for large tenants</td><td>Good; per-tenant data boundaries</td><td>Moderate; schema migrations fan out across tenants</td></tr>
<tr><td>Pool</td><td>Everything: shared tables with a <code>tenant_id</code> column</td><td>Logical only; one missing filter leaks data</td><td>Cheapest and simplest to run at thousands of small tenants</td></tr>
</tbody>
</table>
<p>Many SaaS products use pool for the long tail of small customers and offer silo (at a premium) for enterprise customers who need dedicated infrastructure, their own encryption keys, or residency guarantees.</p>

<h3>Tenant-aware row-level security</h3>
<p>In a pool model, relying on every developer remembering <code>WHERE tenant_id = ?</code> is the IDOR problem at tenant scale. Defence in depth: put the filter in a shared data-access layer <em>and</em> have the database enforce it. PostgreSQL row-level security (RLS) does this:</p>
<pre><code data-lang="sql">-- One-time setup
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;   -- applies to the table owner too

CREATE POLICY tenant_isolation ON invoices
  USING      (tenant_id = current_setting('app.tenant_id')::uuid)   -- existing rows: SELECT, UPDATE, DELETE
  WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);  -- new rows: INSERT, UPDATE

-- The app connects as a role WITHOUT superuser or BYPASSRLS.
-- Per request, inside a transaction (SET LOCAL resets at commit, which
-- matters with pooled connections):
BEGIN;
SET LOCAL app.tenant_id = '6f1c2a90-8d3e-4b7a-9e21-3c5d7f0a1b22';
SELECT id, amount FROM invoices WHERE status = 'open';  -- only this tenant's rows
COMMIT;
</code></pre>
<p>The tenant ID must come from the authenticated token, never from a request parameter. Index on <code>(tenant_id, ...)</code> so the policy filter is cheap, and consider partitioning or sharding by tenant as you grow.</p>

<h3>Noisy neighbours</h3>
<p>In shared infrastructure one tenant's heavy report or traffic spike can starve everyone else. Mitigations: per-tenant rate limits and quotas at the gateway; per-tenant concurrency limits and fair queuing in job workers (round-robin across tenants instead of a single FIFO that one tenant can flood); query timeouts; moving whales to dedicated shards or silos; and <strong>cell-based architecture</strong>, where tenants are spread across independent copies of the stack so any failure or overload is limited to one cell's tenants. Measure per-tenant usage so you can see who is noisy and price accordingly.</p>

<h3>Audit logs</h3>
<p>Security and compliance both need a trustworthy record of who did what: logins, permission changes, data exports, admin and support-staff access to customer data, key usage. Audit logs differ from debug logs: they are structured events (<code>actor, action, resource, tenant, timestamp, source IP, result</code>), append-only, written to a separate store that application operators cannot modify (write-once storage, or a hash chain where each entry includes the hash of the previous one so tampering is detectable), retained for the period regulations require, and often exposed to enterprise tenants so they can audit their own users. Record that data was accessed, not the sensitive data itself.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> for a SaaS design, state the tenancy model and why ("pool with tenant_id and Postgres RLS for small tenants, dedicated cells for enterprise"), how you stop noisy neighbours (per-tenant quotas, fair queues), and how deletion and residency work (regional cells, erasure events, crypto-shredding for backups). Few candidates mention these, and interviewers notice.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> personal data leaking into places nobody tracks: request logs containing emails in URLs, analytics events with full names, error-tracking payloads, ML training sets, and support tickets. These copies break erasure promises. Scrub at the source and keep a data inventory.</p>
</div>
`,
      takeaways: [
        "Classify data (public, internal, confidential, restricted) and tag schemas so tooling can enforce encryption, retention and logging rules.",
        "Data minimisation through collecting, keeping and spreading less, plus pseudonymisation and tokenisation, shrinks both risk and compliance scope.",
        "Erasure is a distributed workflow across every store and processor; backups are handled by retention limits or crypto-shredding per-user keys.",
        "Residency is usually met with regional cells and a home region pinned per tenant or user.",
        "Silo, bridge and pool tenancy trade isolation against cost; pool designs need tenant filters enforced in both code and the database, such as Postgres RLS.",
        "Limit noisy neighbours with per-tenant quotas, fair queuing and cells, and keep append-only, tamper-evident audit logs."
      ],
      quiz: [
        { q: "A user invokes the right to erasure, but their data exists in 90 days of immutable database backups. Which technique makes that data unreadable immediately without rewriting backups?", options: ["Deleting the primary rows only", "Crypto-shredding: deleting the per-user encryption key that protects their data", "Compressing the backups", "Moving backups to another region"], answer: 1,
          explain: "If each user's data is encrypted with its own key, destroying the key renders every copy, including backups, unreadable at once." },
        { q: "In a pool multi-tenant Postgres database, what does row-level security add beyond application WHERE clauses?", options: ["Faster queries", "Automatic sharding", "Database-enforced tenant filtering, so a forgotten application filter cannot leak other tenants' rows", "Encryption at rest"], answer: 2,
          explain: "RLS is defence in depth: the database applies the tenant policy to every query from the app role, regardless of what the code remembered." },
        { q: "An enterprise customer demands dedicated infrastructure, its own encryption keys and EU-only data storage. Which tenancy model fits best for that customer?", options: ["Silo", "Pool", "Shared tables with tenant_id", "A single global database"], answer: 0,
          explain: "A silo gives the tenant its own stack or database, making dedicated keys, residency and independent restores straightforward, at higher cost." },
        { q: "One tenant submits 50,000 export jobs and every other tenant's jobs stall for hours. What is the most direct fix?", options: ["Add more RAM to the database", "Turn on row-level security", "Encrypt the job payloads", "Per-tenant quotas and fair queuing across tenants in the job system"], answer: 3,
          explain: "A single FIFO lets one tenant monopolise workers. Per-tenant limits and round-robin scheduling restore fairness; RLS and encryption address isolation of data, not capacity." }
      ],
      reading: [
        "Designing Data-Intensive Applications, ch. 12 'The Future of Data Systems' (doing the right thing, privacy)",
        "GDPR text: Articles 5, 17 and 33",
        "AWS SaaS Lens / SaaS architecture fundamentals on silo, pool and bridge models",
        "PostgreSQL documentation, 'Row Security Policies'"
      ]
    }
  ]
});
