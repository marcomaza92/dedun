# Sync Dino prices

Dino does not answer the servers the app runs on, so the app cannot ask it for prices itself. `pnpm sync:prices` asks Dino from your own computer and sends the prices to the app, which saves them and shows how old they are.

Run it from a computer on a connection Dino accepts, such as a home connection in Argentina. It is meant for light, personal use: it asks Dino for one product per second.

## Before you start

- git, Node 20.12 or newer, and pnpm.
- The address of the app and its sync token. The token is a secret: get it from whoever runs the app.

## Set up (once per computer)

```bash
git clone <this repository>
cd dedun
pnpm install
cp .env.sample .env
```

Open `.env` and fill in the two values:

| Name | What to put |
|---|---|
| `DEDUN_URL` | The address of the live app, starting with `https://` |
| `SYNC_TOKEN` | The sync token |

Git ignores `.env`. Keep it that way.

## Run

```bash
pnpm sync:prices
```

Run it after you add products to a list, and before you go shopping. A barcode that was scanned and has no Dino price yet is picked up on the next run.

What it does:

1. Asks the app what to look up: product names typed in lists and barcodes of chosen or scanned products. It learns nothing about who typed them.
2. Looks each one up on Dino, one request per second.
3. Sends the answers back in small batches.
4. Prints how many it looked up, saved, did not find and failed.

One run covers up to 500 lookups (about eight minutes); run it again for the rest. Running it again the same day only looks up what is new or failed.

## If something goes wrong

| You see | What it means |
|---|---|
| `Set DEDUN_URL and SYNC_TOKEN in .env` | A value is empty, or you are not running from the folder that holds `.env`. |
| `DEDUN_URL must start with https://` or `is not an address` | Fix the address in `.env`. |
| `The app refused the token (401)` | The token is wrong or has been changed. |
| `The app answered … Check DEDUN_URL` | The address is not the app's. |
| `Could not reach …` | No internet connection, or a mistyped address. |
| `Stopped: Dino refused 3 requests in a row` | Dino does not accept this connection right now. Try later or from another network. Do not keep retrying. |
| `0 names and 0 barcodes` | Nothing is waiting. Add products to a list first. |

## Keep the token safe

- Never commit `.env`, and never paste the token into an issue, a chat or a log.
- To change it, set a new value in the app's settings and put the same value in every `.env`. The old one stops working at once.
