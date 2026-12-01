# Deploy the RagKno backend on Oracle Cloud (OCI)

This guide runs the FastAPI backend on one Oracle Cloud Ampere A1 (Arm) instance with Docker Compose and Caddy for HTTPS. The frontend stays on Cloudflare Pages and PostgreSQL stays on your managed provider (for example Supabase); neither moves.

It uses the Compose files in [`deploy/aws/`](../deploy/aws/). Despite the directory name, they are provider-neutral: Docker, Caddy, and a persistent volume. The image builds for Arm without changes, because every compiled dependency in `uv.lock` (PyTorch CPU, Chroma, onnxruntime, psycopg2, and the rest) publishes Linux aarch64 wheels.

If you are moving an existing EC2 deployment, complete sections 1–3, then follow [Migrating from AWS EC2](#migrating-from-aws-ec2) instead of section 4.

## Account and cost boundary

Oracle's [Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) currently include, in your **home region** only:

- Ampere A1 compute: 1,500 OCPU hours and 9,000 GB hours per month, equivalent to **2 OCPUs and 12 GB of memory** running continuously.
- 200 GB of block storage in total (boot and block volumes combined) and five volume backups.
- 20 GB of Object Storage.

Check that page before you launch; limits change. Things to know:

- **The home region is permanent.** Choose one close to your users where A1 is available.
- **"Out of host capacity"** means the region temporarily has no free A1 capacity. Try another availability domain, retry later, or upgrade to Pay As You Go. Oracle states it does not charge for Always Free resources after an upgrade, only for usage above the limits. If you upgrade, create a budget alert and keep the instance at 2 OCPUs / 12 GB.
- **Idle reclamation.** Oracle may reclaim an Always Free instance that is idle for 7 days: 95th-percentile CPU, network, and (for A1) memory utilization all below 20%. A low-traffic RagKno backend can meet that definition. Back up `/data` (section 6) so a reclaimed instance is an inconvenience, not data loss.

## 1. Create the network

Networking → Virtual Cloud Networks → **Start VCN Wizard** → **Create VCN with Internet Connectivity**.

In the public subnet's [security list](https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/securitylists.htm), add stateful ingress rules:

| Source | Protocol / port | Purpose |
| --- | --- | --- |
| Your IP `/32` | TCP 22 | SSH |
| `0.0.0.0/0` | TCP 80 | Caddy certificate challenge and redirect |
| `0.0.0.0/0` | TCP 443 | HTTPS API |

Keep the backend port 7860 closed; only Caddy reaches it, over the Compose network.

## 2. Create the instance

Compute → Instances → **Create instance**:

- Image: **Canonical Ubuntu 24.04** (Always Free eligible).
- Shape: **VM.Standard.A1.Flex**, 2 OCPUs, 12 GB memory.
- Networking: the VCN's public subnet, with a public IPv4 address.
- SSH keys: generate a key pair and download the private key.
- Boot volume: about 100 GB. The image, Python packages, and model cache need room; the free total is 200 GB.

After creation, convert the instance's public IP to a [reserved public IP](https://docs.oracle.com/en-us/iaas/Content/Network/Tasks/managingpublicIPs.htm). An ephemeral IP survives stop/start but is released if the instance is terminated.

## 3. Prepare the server

```bash
chmod 400 ~/Downloads/ssh-key-oracle.key
```

```bash
ssh -i ~/Downloads/ssh-key-oracle.key ubuntu@ORACLE_PUBLIC_IP
```

Oracle's Ubuntu images ship host firewall (iptables) rules that reject inbound traffic except SSH, **in addition to** the security list. Without this step, ports 80 and 443 stay closed even with the ingress rules above:

```bash
sudo iptables -I INPUT 6 -p tcp -m multiport --dports 80,443 -j ACCEPT && sudo netfilter-persistent save
```

Install Docker and clone the repository:

```bash
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2 git && sudo systemctl enable --now docker && git clone https://github.com/Ragkno/Ragkno.git && cd Ragkno
```

## 4. Configure and start (new deployment)

```bash
cp deploy/aws/.env.example deploy/aws/.env && chmod 600 deploy/aws/.env
```

Fill in `deploy/aws/.env` as described in the [AWS guide's configuration section](AWS_DEPLOYMENT.md#3-configure-hostname-and-secrets): `BACKEND_DOMAIN`, a random `RAGKNO_SESSION_SECRET` (`openssl rand -hex 32`), database, model provider, and Google OAuth values.

Create a DNS A record for `BACKEND_DOMAIN` pointing to the reserved IP. If Cloudflare manages the zone, keep the record **DNS only** so Caddy can obtain its certificate. Then build and start:

```bash
sudo docker compose --env-file deploy/aws/.env -f deploy/aws/compose.yaml up -d --build
```

```bash
sudo docker compose --env-file deploy/aws/.env -f deploy/aws/compose.yaml logs --tail=100 backend caddy
```

The first build and the first readiness check download packages and models; allow several minutes.

## 5. Verify and connect the frontend

```bash
curl -fsS https://YOUR_BACKEND_HOSTNAME/health/ready
```

In Cloudflare Pages → Settings → Variables and Secrets, set the production runtime binding `BACKEND_ORIGIN=https://YOUR_BACKEND_HOSTNAME` (no `/api` suffix) and redeploy Pages. Then:

```bash
curl -fsS https://YOUR_PAGES_DOMAIN/api/health/ready
```

Test registration or sign-in, a small upload, a streamed answer with citations, and Google Drive if enabled. Check memory with `sudo docker stats --no-stream` and disk with `df -h`.

## 6. Backups

- **Boot volume backups.** Block Storage → Boot Volumes → your volume → attach a [backup policy](https://docs.oracle.com/en-us/iaas/Content/Block/Tasks/schedulingvolumebackups.htm). Always Free includes five volume backups in total.
- **Data archive.** The `ragkno_backend_data` volume holds the Chroma index and pending ingestion jobs. Archive it, without the re-downloadable model cache, and store the file off the instance (for example in Object Storage):

```bash
sudo docker run --rm -v ragkno_backend_data:/data -v "$PWD":/backup alpine tar czf /backup/ragkno-data.tgz --exclude=./huggingface -C /data .
```

PostgreSQL is backed up separately by your database provider or with `pg_dump`.

## Migrating from AWS EC2

The database is shared and unchanged; only the Chroma index and job queue on the EC2 data volume move. Prepare the Oracle instance first (sections 1–3), so the switchover is short.

1. **Reuse the existing environment file. Do not generate new secrets.** `RAGKNO_SESSION_SECRET` keeps users signed in, and when `RAGKNO_ENCRYPTION_KEY` is empty it also derives the key for stored Drive tokens. A new value signs everyone out and forces every Drive user to reconnect. Copy it through your computer:

   ```bash
   scp -i ~/Downloads/ragkno-aws.pem ubuntu@EC2_IP:~/Ragkno/deploy/aws/.env ./ragkno.env
   ```

   ```bash
   scp -i ~/Downloads/ssh-key-oracle.key ./ragkno.env ubuntu@ORACLE_PUBLIC_IP:~/Ragkno/deploy/aws/.env
   ```

   ```bash
   rm ./ragkno.env
   ```

   On Oracle, run `chmod 600 ~/Ragkno/deploy/aws/.env`.

2. **Build ahead of time on Oracle** (creates the image, containers, and empty volumes without starting them):

   ```bash
   sudo docker compose --env-file deploy/aws/.env -f deploy/aws/compose.yaml build && sudo docker compose --env-file deploy/aws/.env -f deploy/aws/compose.yaml create
   ```

3. **Stop the EC2 backend, then archive its data.** Stop it first: both servers share PostgreSQL, but each has its own Chroma index, so uploads accepted by both would leave the index and the database out of step. On EC2, from `~/Ragkno`:

   ```bash
   sudo docker compose --env-file deploy/aws/.env -f deploy/aws/compose.yaml stop backend && sudo docker run --rm -v ragkno_backend_data:/data -v "$PWD":/backup alpine tar czf /backup/ragkno-data.tgz --exclude=./huggingface -C /data .
   ```

4. **Copy the archive** through your computer:

   ```bash
   scp -i ~/Downloads/ragkno-aws.pem ubuntu@EC2_IP:~/Ragkno/ragkno-data.tgz .
   ```

   ```bash
   scp -i ~/Downloads/ssh-key-oracle.key ragkno-data.tgz ubuntu@ORACLE_PUBLIC_IP:~/Ragkno/
   ```

5. **Restore on Oracle.** The backend container runs as UID 1000, so restore ownership too:

   ```bash
   sudo docker run --rm -v ragkno_backend_data:/data -v "$PWD":/backup alpine sh -c "tar xzf /backup/ragkno-data.tgz -C /data && chown -R 1000:1000 /data"
   ```

6. **Switch DNS and start.** Change the backend hostname's A record to the Oracle reserved IP (DNS only), then:

   ```bash
   sudo docker compose --env-file deploy/aws/.env -f deploy/aws/compose.yaml up -d && sudo docker compose --env-file deploy/aws/.env -f deploy/aws/compose.yaml logs -f --tail=100 caddy backend
   ```

   If the hostname is unchanged, Cloudflare Pages `BACKEND_ORIGIN` and the Google OAuth redirect URIs (which use the frontend domain) need no changes.

7. **Verify** with section 5. Ask a question about a document indexed **before** the move to confirm the Chroma index arrived intact. If AgentRouter is enabled, check it from your computer in a local checkout: `uv run python scripts/check_agentrouter.py --env-file PATH_TO_A_TEMPORARY_COPY_OF_THE_ENV_FILE`, then delete that copy. The script is not part of the Docker image.

8. **Rollback.** Until you are satisfied, keep EC2. To roll back, point the A record at EC2 again and start its backend; its data volume is untouched. Note that uploads made on Oracle in the meantime are not on EC2.

9. **Decommission AWS** after several days of normal operation: terminate the instance, check EC2 → Volumes and Snapshots for leftovers, release any Elastic IP, delete the key pair, and confirm in Billing that nothing is still running.

## Updating

Pull the reviewed revision and rebuild with the `up -d --build` command from section 4. Never run `docker compose down -v`: it deletes the data volume.
