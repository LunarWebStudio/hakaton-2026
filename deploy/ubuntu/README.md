# Ubuntu-сервер и Windows-ПК подписи

На Ubuntu 24.04 размещаются API, PWA и PostgreSQL через Docker Compose. 1С публикуется отдельно администратором учебной среды. КриптоПро и закрытые ключи остаются на физическом Windows-ПК, подключённом к PWA как рабочее место подписи. Устанавливать КриптоПро на Ubuntu или переносить туда закрытые ключи не требуется.

В Ubuntu-образ включены OpenSSL 3, ГОСТ engine из пакета `libengine-gost-openssl` и Python-проверка CMS. Они проверяют полученную подпись по точным байтам и возвращают отпечаток фактического подписанта. Затем API сверяет его с привязкой сотрудника. Поддерживаются только отдельная CMS, один подписант и действующий по датам сертификат. Цепочка доверия и отзыв пока не проверяются.

## Установить Docker

Используйте [официальную инструкцию Docker Engine для Ubuntu](https://docs.docker.com/engine/install/ubuntu/). Нужен Compose plugin. Установку самой 1С в Docker эта сборка не выполняет — в предоставленной среде базу публикует администратор.

```bash
git clone https://github.com/vafidev/test_test.git ot-pwa
cd ot-pwa
cp deploy/ubuntu/.env.example deploy/ubuntu/.env
chmod 600 deploy/ubuntu/.env
```

Заполните `deploy/ubuntu/.env` приватно:

- `PUBLIC_HOST` — ваш настоящий домен, DNS которого указывает на Ubuntu.
- `PUBLIC_URL` — тот же домен с `https://`, без завершающего слеша.
- `CORS_COOKIE_DOMAIN` — тот же домен без схемы и порта.
- `POSTGRES_PASSWORD` — случайный hex-пароль, например результат `openssl rand -hex 24`.
- `BETTER_AUTH_SECRET` — случайный секрет от 32 символов.
- `MAIN_ADMIN_EMAIL` и `MAIN_ADMIN_PASSWORD` — данные администратора PWA.
- `ONE_C_REMOTE_URL` — выданный администратором адрес, заканчивающийся `/hs/otpb/v1`.
- `ONE_C_EXCHANGE_TOKEN` — согласованный с константой 1С секрет от 32 ASCII-символов.
- `ONE_C_REMOTE_AUTHORIZATION` — значение заголовка Authorization, если требуется шлюзом или 1С.

Не копируйте рабочий `.env` в образ. `.dockerignore` исключает секреты и выгрузки баз. На Ubuntu откройте входящие порты 80 и 443 для Caddy. Порты PostgreSQL, API и внутреннего PWA контейнеры наружу не публикуют. Домен и доступные 80/443 нужны для автоматического HTTPS.

## Собрать и запустить

Выполняйте из корня репозитория:

```bash
docker compose --env-file deploy/ubuntu/.env -f deploy/ubuntu/compose.yml build api
docker compose --env-file deploy/ubuntu/.env -f deploy/ubuntu/compose.yml up -d db
# Применение схемы к новой базе. При обновлении существующей сначала сделайте backup.
docker compose --env-file deploy/ubuntu/.env -f deploy/ubuntu/compose.yml run --rm api bun run --cwd packages/database db:push
docker compose --env-file deploy/ubuntu/.env -f deploy/ubuntu/compose.yml up -d
docker compose --env-file deploy/ubuntu/.env -f deploy/ubuntu/compose.yml ps
```

`PUBLIC_URL` встраивается в production-сборку браузера. После смены домена пересоберите образ. Серверный SSR обращается к API по внутреннему `http://api:3000`. Caddy отправляет `/rpc` и `/api/auth` в API, остальные запросы — в production PWA на 3001. Для обновления меняйте один согласованный образ API и web.

Аккаунт администратора создаётся при первом старте API. Изменение пароля в `.env` не меняет пароль уже существующего аккаунта. PostgreSQL хранится в volume `pgdata`; не удаляйте volume при обновлении.

## Подключить 1С и Windows

Следуйте [инструкции публикации HTTP-сервиса](../../integrations/1c/HTTP-API.md). В 1С включите HTTP-режим и настройте общий ключ. Проверьте `/health`, затем создание доступа и назначение документа.

На Windows установите КриптоПро CSP, Browser plug-in и расширение браузера. В том же профиле Windows должны быть доступны ключи нужных сотрудников. Откройте **публичный HTTPS-адрес PWA**, войдите администратором, привяжите сертификат сотрудника и нажмите «Подключить рабочее место». Оставьте вкладку открытой. Адрес localhost Windows-ПК на сервере нигде не задаётся.

Сотрудник входит в свою учётную запись с телефона, читает документ и нажимает подписать. Рабочее место получает запрос исходящим опросом, вызывает локальный КриптоПро и отправляет подпись серверу. Сервер проверяет CMS, сохраняет результат и возвращает его в журнал 1С следующим циклом обмена.

## Проверка и диагностика

```bash
docker compose --env-file deploy/ubuntu/.env -f deploy/ubuntu/compose.yml logs --tail=80 api web proxy
docker compose --env-file deploy/ubuntu/.env -f deploy/ubuntu/compose.yml exec api openssl engine -t gost
```

Не публикуйте полный вывод конфигурации Compose: он может содержать значения секретов. Ошибка `[1C HTTP] onec_http_401` указывает на авторизацию, 404 — на публикацию / адрес, `sync_failed` — на соединение или контракт. Пустая очередь подписания требует проверки подключённой вкладки Windows. Не записывайте ознакомление вручную вместо устранения ошибки проверки подписи.

Резервная копия PostgreSQL:

```bash
docker compose --env-file deploy/ubuntu/.env -f deploy/ubuntu/compose.yml exec -T db pg_dump -U ot_pwa -d ot_pwa -Fc > ot-pwa.backup
```

Храните дамп и выгрузку `.dt` приватно. Вместе они нужны для переноса всей истории. Docker-образ не содержит рабочие данные 1С, дамп PostgreSQL или сертификаты с закрытыми ключами.

## Проверка Linux-криптографии

```bash
docker run --rm otpb-app:ubuntu /opt/cms-venv/bin/python tests/linux-cms.test.py
```

Тесты должны пройти в собранном образе. Отдельно проверьте реальную ГОСТ-подпись, полученную с рабочего места Windows, и полный возврат в опубликованную 1С. Автоматический API Госключа в этот сценарий не добавлен.

Официальные сведения о [пакете ГОСТ для Ubuntu](https://packages.ubuntu.com/noble/libengine-gost-openssl) и [проверке CMS в OpenSSL](https://docs.openssl.org/3.0/man1/openssl-cms/).

## Статус проверки перед передачей

Нативные изолированные проверки 1С и 10 тестов удалённого обмена прошли. В минимальном Ubuntu-контейнере прошли 9 криптографических тестов, включая ГОСТ-2012. Финальная сборка полного образа приложения остановлена по просьбе пользователя и не считается проверенной. Внешняя публикация 1С и полный сценарий через предоставленный домен требуют участия администратора и ещё не проверены.
