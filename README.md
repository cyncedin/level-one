# Level One

A negotiation game set in Chiang Mai. Mali wants 800 baht for a bag. You have 600. Talk to her at the night market and see if you can find a deal that works for both of you.

![Chiang Mai adventure map](assets/chiang-mai.png)

Built for the Grok Bot Hackathon in Chiang Mai. The prototype has one playable level in German, with dialogue choices and an optional real-world negotiation case. The café and temple preview future levels.

## Play locally

Use Node.js 22.16 or later and npm.

```sh
npm ci
npm start
```

Open [the game](http://127.0.0.1:3218/) and choose **Zum Markt**. The game runs without API keys. Set `PORT` to change the local port.

## Optional practice case

To enable Exa, set `EXA_API_KEY` in your environment or in a local `.env.local` file. Use [.env.example](.env.example) as a template. Keep credentials out of Git. Restart the server after changing the environment.

After the deal, choose **Was habe ich gelernt?** and then **Praxisfall mit Exa**. Only the second click requests a case. The server sends a fixed query without player data. This search may use Exa credits. The first successful case is cached until the server restarts.

Read the conflict, make your own offer, then reveal the agreement and check the sources behind the AI summary. If Exa is unavailable, the completed level stays unlocked.

The ElevenLabs key in the template is reserved for voice support. This version makes no ElevenLabs requests.

## Tests

Run `npm test`. Tests use mocked responses and require no API keys.
