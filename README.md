# IPL Auction

A live, multiplayer version of the college-fest IPL Auction game. Friends join a room from their own phones, bid for players in real time, then each picks their best XI. The valid XI with the most points wins.

## How a game works

1. **Create a room.** The host picks which franchises are playing (this sets the number of teams) and shares the 6-letter room code.
2. **Join.** Each friend joins with the code and claims one of the chosen franchises.
3. **Set up.** The host picks the player sheet (Current IPL or any season 2008–2026, or their own CSV) and can change the rules.
4. **Auction.** Players come up one at a time, in sets. With a built-in sheet the sets are mixed: each set of 8 holds one player from every points band (one star, one good player … one cheap player) and any role, and which set comes next is random. Players see a player's set only when he comes up. Every bid resets the clock; when it runs out the player is sold. Unsold players get one more round.
5. **Pick your XI.** Each team chooses 11 from its squad. Nothing is checked until the reveal.
6. **Reveal.** The host reveals results. XIs that break a rule are marked invalid, with the reason.

## Rules (defaults, editable by the host)

| Rule | Default |
|---|---|
| Purse | ₹100 Cr |
| Squad | Up to 15 players (blocked at 16) |
| Bidding | Blocked only if you can't afford it, your squad is full, or you already lead |
| Increments | +₹20 L under ₹2 Cr, +₹25 L up to ₹5 Cr, +₹50 L above |
| Timer | 15 s, reset on every bid |
| XI | Exactly 11, max 4 overseas, at least 1 WK, 3 BAT, 1 AR, 3 BOWL (checked only at the reveal) |
| Winner | Highest XI points among valid teams; ties go to more purse left |
| Auction pool | 15 players × number of teams, keeping the sheet's role mix and taking the top of each role |

## Built-in player sheets

Player values come from real IPL matches in [Cricsheet](https://cricsheet.org) data (Open Data Commons Attribution License).

- **Modes:** *Current IPL* (last two seasons) or a single season from 2008 to 2026.
- **Value:** 40% recent form (fantasy-style points per match), 35% IPL career, 25% international matches. Form and career are ranked within each role, so the best bowler is valued like the best batter. Values sit between 40 and 82.
- **Every game is different:** each room draws a new pool (15 per team, marquee stars always in, others drawn at random with better players more likely, at least 1.5× the XI minimum of each role) and rolls a form for every player (cold −20% to hot +20%). Points never reach 100.
- **Known data gaps:** Cricsheet has no Afghanistan internationals, so Afghan players are marked overseas by hand in `data/player-overrides.json` with approximate international match counts. Some full names are added by hand in `data/name-overrides.json`.

### Rebuilding the catalogue (after each IPL season)

1. Download and unzip into `.cache/cricsheet/`: `ipl_male_json.zip`, `t20s_male_json.zip`, `odis_male_json.zip` from https://cricsheet.org/downloads/, plus `people.csv` and `names.csv` from https://cricsheet.org/register/.
2. Run `npx tsx scripts/build-catalogue.ts` (takes a few minutes). It writes `data/catalogue.json`.

## Own sheet format (optional)

A CSV with these columns (header row required):

```
name,role,overseas,base_price_lakh,points,set
Virat Kohli,BAT,no,200,97,Marquee
Rashid Khan,BOWL,yes,200,96,Marquee
```

- `role`: `WK`, `BAT`, `AR` or `BOWL`
- `overseas`: `yes` or `no`
- `base_price_lakh`: whole number in lakhs (200 = ₹2 Cr)
- `set` (optional): sets are auctioned in the order they first appear in the sheet. Players inside a set come up in a random order, and nobody's screen receives the upcoming order.
- When the pool is trimmed, the top players of each role (in sheet order) are kept.


## Run locally

Needs Node.js 22+.

```bash
npm install
npm run dev        # server on :3001, app on http://localhost:5173
npm test           # rules, built-in sheets, full auction over real sockets
npm run simulate -- --code ABC123   # bots join your room
npm run simulate -- --auto --teams 4  # bots-only game, result printed
```

To try it as a group on one Wi-Fi, run `npm run build && npm start` and open `http://<your-computer's-ip>:3001` on each phone.

## Deploy

The server keeps every room in memory and runs the timers, so it needs an always-on Node host, not a serverless one. It runs on Render and also serves the built app, so the Render URL alone is the whole game. Vercel can host a second copy of the app that talks to the Render server; it cannot host the server.

### 1. Server on Render (`render.yaml`)

1. Push the repo to GitHub.
2. In the Render dashboard: **New > Blueprint**, connect the repo, and apply. `render.yaml` sets the free plan, Node 22.12, the build (`npm ci --include=dev && npm run build`), the start command (`npm start`) and the health check (`/healthz`).
3. Render asks for three values. All may be left empty for a first deploy:
   - `CLIENT_ORIGINS`: the Vercel URL from step 2 below, e.g. `https://your-app.vercel.app` (comma-separated if there are several, no trailing slash). Sockets from any other site are refused; the Render URL itself always works.
   - `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`: from a free database at upstash.com. Without them rooms are lost whenever the server restarts.
4. Open `https://<service>.onrender.com` and play.

Free Render services sleep after 15 minutes without traffic and take about a minute to wake. Open the link a minute before you play.

### 2. App on Vercel (`vercel.json`, optional)

1. Import the repo in Vercel, or run `vercel link` in the project folder.
2. Set the server URL for the build: `vercel env add VITE_SERVER_URL production`, value `https://<service>.onrender.com`.
3. Deploy: `vercel --prod`.
4. Put the Vercel URL in `CLIENT_ORIGINS` on Render (Environment tab) and save; Render redeploys.

`VITE_SERVER_URL` is read when the app is built, so redeploy on Vercel after changing it. Vercel preview deployments have their own URLs and are refused by the server unless they are added to `CLIENT_ORIGINS`.
