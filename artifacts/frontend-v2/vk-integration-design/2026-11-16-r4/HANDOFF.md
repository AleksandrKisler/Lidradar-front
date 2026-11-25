# VK · исправления модальных окон R4 · 16.11.2026
Статус: визуальные правки выполнены; draft ожидает просмотра Founder. Функциональность ручного Callback остаётся для последующего обсуждения.

## Результат
- Во81 существующем modal host добавлен backdrop между фоном и диалогом. Dropdown внутри окна не получает второго затемнения.
- Добавлены36 контекстных вариантов онбординга на его фоне. Положение и размеры внешнего окна соответствуют открытым Telegram-эталонам на1440/834/390. Телефонное представление полноэкранное.
- Всего текущих draft frames168:132 прежних и36 новых.117 затронутых PNG экспортированы заново;51 немодальный кадр использует прежний R3 SHA без ненужной перегенерации.

Открытая форма VK: [desktop](https://www.figma.com/design/jN8Hhzn6ObIAEi7FoY9kPu/?node-id=2123-20232), [tablet](https://www.figma.com/design/jN8Hhzn6ObIAEi7FoY9kPu/?node-id=2123-21589), [mobile](https://www.figma.com/design/jN8Hhzn6ObIAEi7FoY9kPu/?node-id=2123-22882). [Обзор с R4 ссылками](https://www.figma.com/design/jN8Hhzn6ObIAEi7FoY9kPu/?node-id=2095-8624).

## Доказательства
[Независимый review](review/REPORT.md): design-only desktop/tablet/mobile PASS по F-R4-01/02. Фактически просмотрены117 actual и3 открытых Telegram references;141/141 frozen inputs сохранили хеши. Дополнительный read-only [readback цвета/effects](review/onboarding-scrim-style-readback.json) закрыл недостающую metadata для36 onboarding scrim.
[Карта](designer/DESIGN-MAP.json), [modal audit](designer/MODAL-AUDIT.json), [точные эталоны](designer/reference-map.json), [авторский handoff](designer/HANDOFF.md) и [manifest автора](designer/manifest.json).

Эталоны479:18640/20470/22084 подтверждены live Telegram prototype destinations и actual PNG. Scrim #1D1D1F, alpha0.1882353, без blur. Onboarding dialog bounds:240/180/960×745,32/113/770×1048,0/0/390×844. Original reference PNG до/после byte-identical; mutation targets не пересекают их поддеревья. Старые R3 evidence не переписывались. Предыдущий PASS не являлся закрытием замечаний Founder.

## Границы
Контракт R2, порядок и смысл ручного подключения, код приложения, API/БД, stage, production, env/токен и модели не менялись. Затронуты макеты шага4/US-M04-02 и связанные modal states, канонические US не изменены. Управление Figma возвращено Lead, дальнейшие изменения не планируются в этом раунде.

Отдельный materialized Telegram integration-host не найден: для него принят подтверждённый scrim pattern, а не выдуманный exact-frame эталон. Переходы к новым onboarding-кадрам доступны через NODE hyperlinks; полный prototype NAVIGATE не удалось включить через Figma API. Это ограничение просмотра, не доказательство работы приложения. Ручной Callback этим раундом не утверждается.
TEST/FUNCTIONAL/runtime UI/live N/A: только исправление Figma. Итоговые проверки/HEAD/хеши — VALIDATION.md и manifest.json.

Lead подготовил briefs, source scope, supplement и интеграцию; product-designer Terra/medium был единственным Figma writer; visual-review Terra/high выполнял независимый read-only review. Backend/QA runtime/DevOps/Expert не подключались. Следующий шаг — просмотр исправленных окон и отдельное обсуждение ручного Callback с Founder.
