This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Sync Dino prices

Dino refuses requests from the servers the app runs on, so its prices are read from your own computer and sent to the live app. It works on any computer with Node 20.12 or newer and pnpm, in four steps:

1. Clone this repository.
2. Run `pnpm install`.
3. Create a `.env` file with two values:
   ```
   DEDUN_URL=https://dedun-ebon.vercel.app
   SYNC_TOKEN=the same value as SYNC_TOKEN in Vercel
   ```
4. Run `pnpm sync:prices`.

It asks the app what to look up (the product names typed in lists and the barcodes of chosen products), asks Dino about each one, at most one request per second, and sends the answers back. At the end it says how many it looked up, saved, did not find and failed. If Dino refuses three requests in a row, it stops.

No database keys and no running app are needed. Running it again the same day only looks up what is new or failed. One run covers up to 500 lookups (about eight minutes); run it again for the rest.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
