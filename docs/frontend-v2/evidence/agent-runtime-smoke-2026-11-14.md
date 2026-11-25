# Codex · Runtime smoke 11 ролей · 14.11.2026

Поручение владельца: проверить обнаружение и запуск всех 11 профилей с нужными
моделями/настройками, без изменений приложения. Story IDs: N/A.
Итог свежего CLI-процесса: **11/11 именованных профилей завершили handshake**;
resolved model и reasoningEffort совпали с TOML.

## Область доказательства

CLI: `0.167.0-alpha.3.2`, установленный вместе с desktop app.
R1 запускался из frontend, R2 — из backend. Config/read из обоих roots подтвердил
Sol/medium, agents.enabled=true, max_concurrent_threads_per_session=3.
Копии конфигов/профилей побайтно одинаковы; статический validator exit 0.

R2 сохраняет доверенные `thread/read` metadata каждого leaf: agentRole, model,
reasoningEffort, parentThreadId, ephemeral. Они сопоставлены по threadId с
`subAgentActivity(kind=started)` (resolved model/effort), завершением turn
и nonce ответом. Модель/effort не выводятся из самоотчёта агента.
Все leaf имеют одного root-parent, ephemeral=true; вложенных агентов нет.
Максимум одновременно активных leaf: **2**, при настроенном лимите 3.
Это наблюдение прогона, не стресс-тест отказа четвёртого запуска.

Для smoke процесс использовал ephemeral=true, read-only sandbox,
approvalPolicy=never и отключённые shell/apps/plugins/memories/skill instructions
только в памяти. Проектные и глобальные конфиги не изменялись.
Проверка не является оценкой качества ролей на продуктовых задачах или
проверкой их Figma/CI/deploy доступов.

## Подтверждённые профили

| Роль                        | Runtime model   | Runtime effort | Запуск и ответ |
| --------------------------- | --------------- | -------------- | -------------- |
| `lidradar-backend`          | `gpt-6.1-sol`   | medium         | PASS           |
| `lidradar-devops`           | `gpt-6.1-sol`   | high           | PASS           |
| `lidradar-expert`           | `gpt-6-astra`   | high           | PASS           |
| `lidradar-explorer`         | `gpt-6-luna`    | high           | PASS           |
| `lidradar-frontend`         | `gpt-6.1-sol`   | medium         | PASS           |
| `lidradar-lead`             | `gpt-6.1-sol`   | medium         | PASS           |
| `lidradar-product-analyst`  | `gpt-6.1-sol`   | medium         | PASS           |
| `lidradar-product-designer` | `gpt-6.1-terra` | medium         | PASS           |
| `lidradar-qa`               | `gpt-6.1-sol`   | high           | PASS           |
| `lidradar-release-manager`  | `gpt-6.1-sol`   | medium         | PASS           |
| `lidradar-visual-review`    | `gpt-6.1-terra` | high           | PASS           |

Основной smoke-root тоже получил Sol/medium; его instructionSources указывают
AGENTS.md соответствующего repo. Наличие TOML не использовалось как доказательство
вызова: все 11 leaf реально завершили модельный ответ в каждом из двух прогонов.

## Текущий desktop-чат и находка QA

Прямой вызов нового `lidradar-product-analyst` в уже открытом desktop-чате вернул
`unknown agent_type`. У него остался прежний каталог. Этот чат не объявляется
обновлённым: для работы с новым набором нужна новая сессия Codex в проекте.
Новые постоянные пользовательские чаты этой проверкой не создавались;
smoke-сеансы и дочерние runtime threads были ephemeral.

R1 подтвердил ответы и model/effort, но collector не сохранил leaf agentRole.
Независимый QA отметил F1 MEDIUM: named-profile identity недостаточно доказана.
R1 evidence и отчёт сохранены. В R2 collector дополнен чтением leaf metadata,
и тест повторён из backend. Идентичность профилей теперь проверяется по agentRole,
а не по заданному агентом task path. Raw spawn arguments отдельно не проверялись;
утверждение о resolved model/effort основано на runtime metadata.
После завершения восемь повторных metadata-read получили `thread not loaded`:
временные leaf уже выгрузились. Это не восемь неудачных модельных вызовов:
первые trusted metadata-read и completed turn сохранены у всех 11.
Позднее поле status=active в сохранённой metadata описывает момент первого
чтения, а итог выполнения определяется отдельным turn/completed.
Независимый аудит R2: **RUNTIME TEST / CONFIG MATCH / NAMED PROFILE IDENTITY —
PASS (11/11)**. F1 CLOSED. QA подтвердил 2031 input hashes/HEAD и неизменность
семи файлов frozen evidence; R1 сохранён. Отсутствие spawn overrides отдельно
не утверждается; подтверждены именно выбранные роли и resolved настройки.

## Команды, snapshot и сохранность

Snapshot: `agent-runtime-smoke-2026-11-14-r2`.
Artifacts во frontend: `artifacts/frontend-v2/agent-runtime-smoke/2026-11-14/`:
`manifest-r2.json`, `runtime-events-r2.json`, `verification-r2.json`,
`fresh-config-read.json`, `desktop-catalog-result.json`, `qa-report-r2.md`.
Скрипты и фрагмент сгенерированной CLI schema сохранены рядом.

| Действие                                                  | Результат                                         |
| --------------------------------------------------------- | ------------------------------------------------- |
| `codex --version`, генерация app-server TypeScript schema | exit 0                                            |
| config probe в исходном shell sandbox                     | exit 1, initialize timeout; модели не запускались |
| config probe с разрешённым внешним исполнением            | exit 0; безопасные поля обоих roots сохранены     |
| `runtime_smoke.py` (R1 frontend)                          | exit 0; 11 завершённых leaf                       |
| `runtime_smoke_r2.py` (R2 backend)                        | exit 0; 11 завершённых named leaf с metadata      |
| `verify_runtime_smoke_r2.py`                              | exit 0; 11 совпадений, inputs unchanged           |
| `validate_agent_setup.py`                                 | exit 0                                            |

До добавления итогового STATUS сверены все 2031 несекретных inputs снимка,
включая untracked: изменений нет. Добавление STATUS сохраняет исходный текст;
сам STATUS и этот новый отчёт — выходные документы проверки.
Приложение/API/продуктовые тесты/CI/Figma/production не менялись;
push/merge/deploy не выполнялись. Продуктовые TEST/FUNCTIONAL/UI: **N/A**.

Финальный `git diff --check` в обоих repo: exit 0. Исходный STATUS сохранён
побайтно после удаления только новой записи; остальные baseline inputs неизменны.
