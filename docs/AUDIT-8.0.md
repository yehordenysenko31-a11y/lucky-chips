# AUDIT-8.0 — серверный аудит Lucky Chips (19.12.2026)

Область: server/src (app, app3, db, games, games2, bots, config), API,
Turso remote-only (каждый SQL = round trip), миграции аддитивные.
Клиентский визуал и admin8 — отдельные агенты.

## P0 — потеря аккаунтов/балансов, невозможность запуска
- Не найдено воспроизводимых. Балансы только через applyTx + леджер,
  verifyLedger зелёный в тестах; миграции 8.0 аддитивны (новые таблицы/
  колонки/индексы), SCHEMA_VERSION поднят до 8.0-profile-notifications-1,
  существующие пользователи/балансы/инвентарь не трогаются.
- Остаточный риск (инфраструктура, не код): в Turso-режиме транзакции
  autocommit, applyTx делает read-modify-write — при двух одновременных
  запросах одного пользователя теоретически возможна гонка баланса.
  Смягчено idempotency-ключами и условными UPDATE в критичных местах
  (бонус, турниры); полностью закрывается только атомарными транзакциями
  или условным UPDATE баланса с проверкой changes (рекомендация на 8.1).

## P1 — неправильные выплаты, зависания, неработающие функции
- Исправлено в 8.0:
  - История раундов не давала баланс до/после и фильтров — добавлены
    balance_before/balance_after в game_rounds (заполняются finishRound и
    recordExternalRound; у старых раундов null), GET /api/history с
    фильтрами и пагинацией, provably fair поля.
  - Не было центра уведомлений — таблица notifications, API
    список/read/read-all/delete, настройки категорий, генерация: заявка и
    принятие в друзья, приглашение за стол, достижение, уровень, награда
    за квест, турнир, ЛС. Вставка одним запросом с учётом настроек.
  - Онлайн: не было приглашения друга за стол и добавления ботов после
    создания комнаты — POST /api/rooms/invite (только друг, уведомление),
    POST /api/rooms/bots (только хост, лимит мест). Polling: version +
    ?since= возвращает {unchanged:true} без тяжёлого view.
  - Витрина/образы: settings принимал произвольный JSON образов без
    проверки владения — PUT /api/profile/showcase и POST /api/outfits/apply
    валидируют владение достижениями/предметами (403), пресеты образов
    именованные, переключение одним запросом.
  - Турниры: не было истории/пьедестала — GET /api/tournaments/history
    (не создаёт турниры), podium в tournamentView. Ленивость 7.0 сохранена.
  - Боты чата: не знали разбивку раундов сегодня по играм, не понимали
    опечатки, могли повторить фразу дословно — todayByGame из game_rounds,
    normalizeTypos (словарь + edit distance 1), анти-повтор, очистка памяти
    диалога POST /api/chat/clear-memory. LLM нет: намерения, честно.
- Известное, не исправлено (существующий дизайн): хост покерной комнаты
  заряжает бай-ины всем членам без их подтверждения; GET /api/rooms/state
  доступен не-членам (закрытые карты скрыты viewerView, ставки рулетки
  публичны за столом).

## P2 — интерфейс/API, производительность
- Индексы добавлены: notifications(user_id,read_at,id), game_rounds
  (user_id,status,created_at) и (user_id,game,created_at), transactions
  (user_id,type,created_at), presence(last_seen), room_members(user_id),
  tournament_entries(user_id), feed_events(user_id,created_at),
  friends(friend_id,status).
- N+1 горячих путей уже закрыт в 6.1/7.0; новые эндпоинты под бюджетами
  query-budget тестов: stats ≤6, history ≤5, operations ≤6,
  notifications ≤6, tournaments/history ≤6 запросов.
- Профиль публичный расширен: витрина, победы/поражения, % побед, статус.

## P3 — улучшения
- Статистика по периодам и играм (GET /api/stats), операции из леджера
  постранично (GET /api/operations), время в приложении из activity.
- Рекомендации: условный UPDATE баланса в applyTx; membership-check для
  rooms/state; rate-limit на notifications read; архив старых уведомлений.
