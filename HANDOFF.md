# Передача работы: свой сервер для лотов маркетов

Этот файл — итог разговора в облачной сессии Claude Code. Сессия на сервере его не видела, поэтому всё нужное здесь.

## Что уже сделано

- Сайт: https://neezzq.github.io/nzSwap/ — статическая сборка, деплоится workflow `.github/workflows/pages.yml`
  при каждом пуше в `claude/pensive-newton-acdhc1` (и по расписанию).
- Работает: поиск по всем подаркам, вкладка «Продажи» (Portals живьём + Fragment из снимка), «Только что выставлены»
  (продажи, новые сверху, опрос каждые 15 с), «Новые улучшения» (`?view=recent`) с распознаванием модели, фона и символа.
- `proxy/worker.js` задеплоен в Cloudflare пользователя как `nzswap-proxy`. Он ходит в партнёрский API Swift Gifts
  (`partners.swiftgifts.tg`), но ключа нет: API платный (тариф Growth), а пользователю нужен бесплатный вариант.
  Пока у прокси нет ключа, сайт сам показывает Portals и Fragment.

## Что решили

Пользователь хочет полностью бесплатный открытый источник или свой сервис. Решили поднять **свой сервис лотов на
сервере пользователя** (этот сервер) с бесплатными законными источниками:

1. **Маркет Telegram** (перепродажа подарков внутри Telegram) — официальный метод MTProto
   `payments.getResaleStarGifts` (лоты с ценой и атрибутами; сортировка по цене, номеру, дате). Нужны `api_id` и
   `api_hash` с my.telegram.org и аккаунт Telegram (лучше отдельный). Сессию создаёт пользователь сам, интерактивно
   в терминале сервера (телефон и код вводит он, не в чат). Учитывать FLOOD_WAIT.
2. **Getgems, MarketApp, Fragment (лоты в блокчейне TON)** — бесплатно через tonapi.io. Проверено:
   `GET https://tonapi.io/v2/nfts/collections/{адрес}/items?limit=100&offset=N` отдаёт у NFT поле `sale`
   (`market.name`, например «Getgems Sales», и `price.value` в nanoTON), а в `metadata` — имя «Plush Pepe #1579»
   и атрибуты. Коллекция Plush Pepe: `0:46fa0e9a864014196a5e7d66f1f83ffdb10f2859bbf2ea9baeabbf14d9ce0d50`
   (метаданные коллекции ссылаются на `https://nft.fragment.com/collection/plushpepe.json`). Адреса остальных
   коллекций нужно найти (например, через tonapi или метаданные Fragment). Бесплатный tonapi без ключа — около 1 запроса
   в секунду; обходить коллекции постепенно и кешировать.
3. **Portals** — открытый API, уже читается браузером (`src/static/sources.ts`), можно добавить и в сервис.

**Не подключать:** Tonnel и MRKT через их внутренние API (см. `CLAUDE.md`), приватный API Fragment.

## Сделано на сервере (2026-12-08)

- Сервер: Ubuntu 26.04, 1 ядро, 2 ГБ, IP 77.221.156.181, своего домена нет. Поставлены `nodejs` 22.22 и Docker 29
  из пакетов Ubuntu. В `nodejs` из Ubuntu нет запуска TypeScript — сервис работает в Docker (образ `node:22`).
- Сервис написан: `market/` (см. `market/README.md`), mtcute вместо GramJS (в GramJS нет `getResaleStarGifts`).
  Запущен: `cd market && docker compose up -d --build`, слушает `127.0.0.1:8790`.
- Portals отдаёт не больше 50 лотов за запрос; tonapi без ключа — не больше 100 и ~1 запрос/с.
- Сайт: Telegram добавлен в `PROXY_MARKETS`, `providerMarket()`, ленту «Только что выставлены»; Tonnel и MRKT
  убраны из `PROXY_MARKETS` (сервис их не отдаёт). `VITE_PROXY_URL` ещё не указан — ждёт HTTPS-адреса.
- Осталось: `.env` с `TG_API_ID`/`TG_API_HASH` и вход в Telegram (пользователь), HTTPS (туннель), адрес в
  `pages.yml`, пуш (на сервере нет доступа к GitHub), проверка вживую.

## Что сделать на сервере

1. Проверить сервер: ОС, Node ≥ 22.13, Docker, свободные порты, есть ли домен.
2. Написать сервис (например, папка `market/`, Node + TypeScript как в `server/`, SQLite для кеша):
   - сборщик маркета Telegram через MTProto (библиотека `telegram` / GramJS), скрипт входа `npm run tg:login`,
     сессия в файле вне репозитория;
   - сборщик лотов из блокчейна через tonapi.io (по коллекциям, по кругу, с паузами);
   - HTTP с **тем же контрактом, что у `proxy/worker.js`**, чтобы сайт переключился без переделки клиента:
     - `GET /health` → `{ ok, key: true }` (поле `key` клиент проверяет в `proxyReady()`);
     - `POST /aggregator?page=&limit=` — тело `{ collections, models, symbols, backdrops, item_num_from, item_num_to,
       min_price, max_price, market[], sort_by }`, ответ `{ total, has_more, items, meta }`;
     - `POST /actions?page=&limit=` — тело `{ type: 'listing', collection, model, symbol, backdrop, min_price,
       max_price }`, ответ `{ items }`, новые сверху (для «Только что выставлены»);
     - элементы: `provider`, `price` / `seller_price_ton`, `title`, `number`, `slug`, `link`, `listed_at`,
       `normalized.gift.{collection, number, slug, attributes.{model,backdrop,symbol}.{name, rarity_percent}}`.
       Как клиент их читает — `toNftItem()` в `src/static/proxy.ts`.
     - CORS: только `https://neezzq.github.io` и localhost. Тело приходит как `text/plain` (JSON внутри).
   - `Dockerfile` и `docker-compose.yml` (тома для базы и сессии Telegram, перезапуск при сбое).
3. HTTPS обязателен (сайт открыт по HTTPS): домен + Caddy, или бесплатный Cloudflare Tunnel (`cloudflared`).
4. Сайт:
   - добавить `'telegram'` в `PROXY_MARKETS` (`shared/types.ts`) и в разбор `providerMarket()` (`src/static/proxy.ts`);
     сейчас Telegram в интерфейсе выключен;
   - указать адрес сервиса: `VITE_PROXY_URL` в шаге «Build the static site» в `.github/workflows/pages.yml`
     (по умолчанию в `src/env.ts` стоит Cloudflare Worker);
   - `npm run typecheck`, `npm run build:static`, проверить, закоммитить, запушить в `claude/pensive-newton-acdhc1`.
5. Проверить вживую: `/health`, лоты Telegram и блокчейна на сайте, ленту «Только что выставлены».

## Что нужно от пользователя

- `api_id` и `api_hash` (my.telegram.org → API development tools) — положить в `.env` на сервере самому.
- Вход в Telegram — сам, в терминале, когда сервис попросит.
- Домен для HTTPS или согласие на Cloudflare Tunnel.
- Для пуша с сервера — доступ к GitHub (`gh auth login` или токен), если нужно коммитить отсюда.
