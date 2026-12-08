# nzSwap market — сервис лотов

Собирает лоты на продаже из бесплатных законных источников в SQLite и отдаёт их сайту
с тем же контрактом, что у Cloudflare-прокси (`proxy/worker.js`):

| Источник | Как читается | Площадки |
|---|---|---|
| Маркет Telegram | официальный MTProto-метод `payments.getResaleStarGifts` (библиотека mtcute), ваш аккаунт | `telegram` |
| Блокчейн TON | tonapi.io: коллекции подарков по 100 NFT, поле `sale` | `getgems`, `marketapp`, `fragment` |
| Portals | открытый поиск `portal-market.com/api` | `portals` |

Названия подарков — из API [@GiftChanges](https://t.me/GiftChanges) (`api.changes.tg`), спасибо им.

Tonnel и MRKT не подключены: официального открытого доступа у них нет (см. `CLAUDE.md`).

## Маршруты

- `GET /health` → `{ ok, key, sources, lots }`. `key: true` — сервис готов, сайт переключается на него.
  `key` становится `true`, когда Portals и tonapi закончили первый полный проход.
- `POST /aggregator?page=&limit=` — лоты; тело `{ collections, models, symbols, backdrops, item_num_from,
  item_num_to, min_price, max_price, market[], sort_by }` → `{ total, has_more, items, meta }`.
  Пока Telegram не закончил первый проход, `meta.partial = true`.
- `POST /actions?page=&limit=` — тело `{ type: 'listing', collection, model, symbol, backdrop, min_price, max_price }`
  → `{ items }`, новые сверху.

Время выставления (`listed_at`): у Portals — точное. У Telegram и блокчейна — когда сервис впервые увидел лот
(Telegram — в пределах нескольких минут, блокчейн — в пределах одного прохода по коллекциям). Лоты, найденные
в самом первом проходе, идут без времени и в ленту «Только что выставлены» не попадают.

Цены — в TON. Лоты Telegram, выставленные только за звёзды, пересчитаны по курсу 1 звезда = 0,013 $
(тот же курс, что на сайте), исходная цена — в `price_stars`.

## Запуск (Docker)

```bash
cd market
cp .env.example .env        # впишите TG_API_ID и TG_API_HASH сами, в чат их не присылайте
docker compose up -d --build
docker compose logs -f market
curl -s localhost:8790/health
```

Вход в Telegram (один раз; телефон, код и пароль вводите сами):

```bash
docker compose run --rm market npm run tg:login
docker compose restart market
```

Сессия лежит в томе `market-data` (`/data/tg-session.sqlite`), не в репозитории. Лучше отдельный аккаунт.
Запросы к Telegram идут не чаще `TG_GAP_MS` (по умолчанию 1,5 с), `FLOOD_WAIT` соблюдается.

HTTPS через Caddy (Let's Encrypt): `SITE_HOST` в `.env` (без домена — `1-2-3-4.sslip.io` по IP сервера),
порты 80 и 443 открыты, затем `docker compose --profile https up -d`. Сейчас: https://77-221-156-181.sslip.io.

Или Cloudflare Tunnel — `TUNNEL_TOKEN` в `.env`, затем `docker compose --profile tunnel up -d`.
В настройках туннеля адрес сервиса — `http://market:8790`.

Без Docker нужен Node 22.13+ с поддержкой TypeScript (официальная сборка; в пакете `nodejs` из Ubuntu её нет):
`npm ci && npm start`.
