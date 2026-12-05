# IPL Auction

A live, multiplayer version of the college-fest IPL Auction game. Friends join a room from their own phones, bid for players in real time, then each picks their best XI. The valid XI with the most points wins.

## How a game works

1. **Create a room.** The host picks which franchises are playing (this sets the number of teams) and shares the 6-letter room code.
2. **Join.** Each friend joins with the code and claims one of the chosen franchises.
3. **Set up.** The host uploads the points sheet (or uses the sample) and can change the rules.
4. **Auction.** Players come up one at a time. Every bid resets the clock; when it runs out the player is sold. Unsold players get one more round.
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

## Points sheet format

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

`public/sample-players.csv` has 150 real IPL players. **Its points are placeholders** generated from list position; replace them with your own sheet.

## Run locally

Needs Node.js 22+.

```bash
npm install
npm run dev        # server on :3001, app on http://localhost:5173
npm test           # rules + full auction over real sockets
```

To try it as a group on one Wi-Fi, run `npm run build && npm start` and open `http://<your-computer's-ip>:3001` on each phone.

## Deploy (Render + Upstash)

The server keeps every room in memory and runs the timers, so it needs an always-on Node host, not a serverless one.

1. **Upstash Redis** (saves rooms so a server restart doesn't lose the game): create a free database at upstash.com and copy the REST URL and token.
2. **Render**: create a new *Web Service* from this repo.
   - Build command: `npm install && npm run build`
   - Start command: `npm start`
   - Environment variables: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
3. Free Render services sleep after 15 minutes without traffic and take about a minute to wake. Open the link a minute before you play.

Without the Upstash variables the app still works, but rooms are lost if the server restarts.
