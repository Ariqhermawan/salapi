// `npm run demo`: the app with sample data, for anyone who has just cloned the repo. It needs no account, no secret and
// no .env file, and it sends nothing to Stellar. next.config.ts refuses this mode in Production.
process.env.NEXT_PUBLIC_LOCAL_PREVIEW = "1";
process.argv.splice(2, 0, "dev");
await import("../node_modules/next/dist/bin/next");
