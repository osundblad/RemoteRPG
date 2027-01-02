# Welcome to RemoteRPG!

RemoteRPG is an ongoing project, and it's still under development. Things may change, features may be added, and occasionally things might break. Thanks for being part of the journey!

> [!WARNING]
> RemoteRPG is actively being developed. Expect changes, new features, and the occasional rough edge. Your patience is appreciated!

> [!TIP]
> You're welcome to run your own RemoteRPG server. Alternatively, [mail me](mailto:olle@eris.se) if you'd like to use my hosted server (at [eris.se](https://eris.se/)), which receives continuous updates as I improve the application. Especially, if you're playing Dungeons & Dragons as I know it is the most popular game, but I currently do not play it myself.

### 💬 Feedback is very welcome!

I'd love to hear what you think! Please share feedback about anything, by [email](mailto:remoterpg@eris.se) or as an [issue](https://github.com/osundblad/RemoteRPG/issues) (public). The app's **Feedback** page has both. Found a security hole? Please [report it privately](SECURITY.md) instead. Tell me:

- What works well?
- What is confusing or difficult to understand?
- What features are missing?
- What could be improved?

I know the help pages are still rather limited. In particular, I'd love to know which parts of RemoteRPG were difficult to understand or use. This helps me prioritize what needs better explanations and documentation.

**Thanks for trying RemoteRPG and helping make it better!**

## What it is

A shared tabletop for playing paper RPGs online. One person (the Game Master) hosts the server; everyone else just
opens a link in a browser.

- The GM uploads maps, draws on the board, and moves PC and NPC tokens. A campaign can have several maps, and
  the GM reveals them to the players one at a time.
- Players move their own PC token. The GM can optionally let players move every PC token and add their own tokens.
- Everything is synced live, so the players can be anywhere on the internet.
- Beyond the board: fog of war, walls, doors and lights, initiative with a fight tracker and log, character sheets,
  random tables, generators for map objects and backgrounds, and Universal VTT map import (`.dd2vtt`, `.df2vtt`,
  `.uvtt`). [USAGE.md](USAGE.md) and the step-by-step guides in [`guides/`](guides) describe them.

Stack: Spring Boot 4.2 (Java 25), WebSocket/STOMP, Postgres, Angular 22 and PixiJS 8.

## Which setup do you want?

| You want to                                             | Read                                                                 |
|---------------------------------------------------------|----------------------------------------------------------------------|
| Play, without a server of your own                      | [eris.se](https://eris.se/), and mail me as above to run games there |
| Try it, or host games from your own computer            | [Host a game from your own computer](docs/host.md)                   |
| Run a server that is always on                          | [Run it in production](docs/production.md), after the one above      |
| Try changes on a copy of your production server         | [Stage](docs/stage.md)                                               |
| Change the code                                         | [Develop RemoteRPG](docs/develop.md)                                 |
| Look up a setting, or set up sign-in, Telegram or email | [Configuration](docs/configuration.md)                               |

How to use the app is in [USAGE.md](USAGE.md), and who may do what in [AccessControl.md](AccessControl.md).

## How it fits together

```
 Players' browsers  --HTTPS/WSS-->  Router  -->  Your computer
                                    (443, 80)     Caddy (TLS)  -->  Spring Boot (:8080)  -->  Postgres
```

Only the machine that hosts the game needs to be reachable from the internet. **Players need no router setup,
no VPN, and no software**: their browsers connect outbound to the host's address.

## License and credits

Made by Olle Sundblad, under the [MIT License](LICENSE). The app's **About** page (`/#/about`) credits the
open source it is made with, and the object generator's About dialog the projects its objects are ported from: [EZ-Tree](https://github.com/dgreenheck/ez-tree)
(MIT, © 2024 Daniel Greenheck) and [gl-rock](https://github.com/Erkaman/gl-rock) (MIT, Eric Arnebäck), whose license
notices are kept in `frontend/src/app/objects/ez-tree/` and `frontend/src/app/objects/gl-rock/`.
