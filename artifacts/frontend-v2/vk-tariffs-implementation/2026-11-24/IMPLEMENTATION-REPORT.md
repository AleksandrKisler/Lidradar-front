# VK и тарифы · реализация по плану 24 ноября

Три зоны объединены в существующем frontend. Текущий снимок **R6-r8**, SHA256 `35f74f1303348651924d35eb47925b64c5367c904056f6423032e50029376d36`: 824 входа, 927 источников. Исправление OWNER подтверждено независимым FUNCTIONAL. R7 TEST/FUNCTIONAL прошли с исключением старого MANAGER; визуальная приёмка R7 выявила два замечания. Они исправлены в R8; независимые TEST и FUNCTIONAL завершены, оба визуальных замечания закрыты свежим review. Независимая визуальная приёмка завершена:1440/834/390 PASS по применимому утверждённому scope, открытых UI findings нет. Все предыдущие FAIL сохранены. Ранее зафиксированный MANAGER-сценарий со сдвигом12 px остаётся **OPEN / DEFERRED_BY_OWNER**. Готовность к выпуску и общий CI PASS не заявлены.

## Реализованный объём

- Тарифы и Точки: общий выбор тарифа, шаги 2–3, назначение и смена редакции, сверка после потери ответа, настройки тарифа и команды. Цены, Growth 2 и ограничения берутся из каталога. F08-05 показывает обе причины отказа. Маршрут `settings-tariff?from=integrations` и возврат сохраняют организацию, права и обязательность первого выбора; черновиком управляет вызывающий раздел.
- Интеграции: обзор V2, карточки TG/VK, личные уведомления, принятая форма VK, полный лимит V15. Использованы существующие connect/check/repair/disconnect. Неизвестный результат перечитывается. Ключ не сохраняется в URL, логах, снимках или постоянном хранилище; черновик привязан к пользователю/организации/правам.
- Радар, риск и Диалоги: канал, подключение и точка; внутренняя переписка по conversation ID, обе роли, одноимённые клиенты, фильтры/поиск/возврат, недоступность и повтор. Сохранена VK read-only семантика. Отдельное отклонение позиции описано ниже.
- Задача 5 и оболочка: блоки каждой зоны сопоставлены с V2 в картах авторов. Проверяются общие формы, состояния и нижний блок сайдбара на длинных страницах. Изменения общих компонентов используют явные варианты.

Story IDs: US-M02-02/04/05/06/07, US-M11-01/04; US-M04-01/02/04/05/06, US-M10-01/07, US-M16-01/03/04/06; US-M05-01/03/06/07/08, US-M07-01/04/05/06/07/08/11.

## Источники и сохранность

Канон — backend `docs/product/plans/2026-11-24-vk-tariffs-frontend-handoff.md` и `artifacts/vk-tariffs-design/2026-11-23-r1/FOUNDER-REVIEW.md`. Приняты D1 r8+r16, D2 r14, D3 r9, D4 и F08 r12 desktop. Проверены SHA 517 экспортов; шесть D1 файлов с pilot-path являются принятым повторным использованием r8/r16. Применён figma-design-to-code. До правок сопоставлены одинаковые состояния и размеры; карты screen → block → V2 находятся в трёх авторских зонах.

Три исполнителя lidradar-frontend, gpt-6.1-sol/medium, работают в текущей копии; Lead владеет общими компонентами и интеграцией. QA и visual-review независимы. Ветка `codex/frontend-v2-access-onboarding-analytics`, HEAD `e6da3c7af24a8a3ae96bb6a35f2b69dbbc2d193d`.

Dirty/untracked сохранены. В R6-r7 134 изменения относительно baseline, удалений runtime/test/tooling/API нет. Двенадцать отсутствующих legacy `.claude/agents/us-m01-*` конфигов отражены в snapshot; Lead и авторы их не удаляли и не восстанавливали поверх внешнего состояния. Backend, Figma, production, права и продукты оплаты не менялись. Commit/push/merge/deploy не выполнялись.

## Проверки и текущий раунд

R6-r4: независимый scoped TEST PASS; FUNCTIONAL PASS_WITH_ACCEPTED_EXCEPTION — 54 свежих PASS, один отложенный strict FAIL, 85 результатов применимы по всем 819 связанным входам/результатам. Check:1491 unit/130 файлов/13 architecture; coverage94.59/86.59/96.78/96.80. Три сборки/audit exit0. CSS177609≤180000, JS997528≤1010000, largest107349≤110100, initial220266≤304800. Native controls18 PASS. Отчёты и raw сохранены в qa/r6-r4.

Независимый R6-r4 visual-review просмотрел реальные browser/Figma изображения 1440/834/390, длинные страницы/sidebar/Task5. Прежние 13 замечаний закрыты; найдено семь новых: blocked/none CTA тарифа, close44 формы точки, композиция Company/Team desktop, положение close-risk и tablet feedback. Итог R6-r4 **UI FAIL**, [протокол](visual/R6-r4-REPORT.md).

В R6-r5 эти семь замечаний исправлены. Авторские проверки: тарифы26 unit/27 native +9 адресных retake; F0810 unit/9 native; риск17 unit/18 layout+6 denied+3 resize; Lead52 unit/9 D2 native. Lint/format/typecheck/diffcheck exit0; исходные неудачные попытки сохранены и не переименованы в PASS. Подробности, файлы, хеши и команды: tariffs/r6-r5/HANDOFF.md, integrations/r6-r5/HANDOFF.md, radar-dialogs/r6-r5/handoff.md, lead/r6-r5/HANDOFF.md.

| Текущий R6-r8 gate | Результат |
|---|---|
| Независимый TEST / обязательные changed-input gates | PASS:1500 unit/130 files/13 architecture/coverage,3 build+audit exit0,60 native PASS/0 FAIL/0 SKIP |
| Затронутый FUNCTIONAL / проверенная применимость прежних результатов | PASS_WITH_ACCEPTED_EXCEPTION:97 fresh PASS+42 verifiedcontinuity+1 oldMANAGEROPEN/DONOTRUN,otherfindings0 |
| Независимый visual-review 1440/834/390 | PASS по утверждённому scope: desktop1440/tablet834/mobile390;0 открытых UI findings; границы точных эталонов указаны ниже |
| Полная E2E-матрица текущего снимка | NOT RUN по решению владельца; обязательный финальный CI впереди |

Текущие бюджеты R8: largest JS110090≤110100 (запас10 байт), CSS179694≤180000, total JS1002974≤1010000, initial220353≤304800. Запас largest мал; любые последующие изменения требуют нового аудита. Все лимиты сохранены. Канонические verdict: `qa/r6-r8/TEST-verdict.json` и `FUNCTIONAL-verdict.json`. Дополнительные3 Company capture прошли отдельно на том же коде/сборке: verification addendum `502355d96a724aafaca7bc73517b48db1ebbedd54a8930b8f2510ff96f2abc57`, без повторных сборок или gates.

Применяются OWNER-R6-TEST-SCOPE.md и OWNER-R6-R4-TEST-SCOPE.md: адресные повторы, применимость по хешам всех связанных входов, обязательные проверки изменившихся входов. Assertions, coverage, бюджеты, baselines, timeouts и skips не ослаблены. Полные успешные прогоны на неизменных входах без основания не повторяются.

R6-r5 независимый TEST остановлен бюджетом: settings110957>110100 (+857 bytes), при unit1500 PASS и успешных сборках. FUNCTIONAL/UI не начинались, raw FAIL сохранён в qa/r6-r5. R6-r6 выделяет общий индикатор сохранения в отдельный статический чанк и связывает стабильные query refs в шаблонах Company/Team. Маршруты, API, DOM и guards сохранены. Авторский аудит exit0:largest110033≤110100,CSS179664,totalJS1002888,initial220353. Итоговые источники и отменённые эксперименты — lead/r6-r6/HANDOFF.md. Независимые TEST/gates прошли; новый OWNER FUNCTIONAL FAIL потребовал следующего исправления. Source release21:54:58UTC, hashes823/681/41 и261 assets MATCH.

## Зафиксированный сценарий +12 px

[Точное воспроизведение и raw](qa/r6-r4/D4-SCROLL-12PX.md), [решение владельца](OWNER-R6-R4-D4-DEFERRAL.md). На неизменном R6-r4, MANAGER1440, естественная лента 30 записей, два одноимённых клиента: первый возврат1128→1128; второй2528→2540. Строгий допуск≤1 px даёт FAIL. Query, tenant, IDs и отсутствие записей совпадают, обе opportunity вернули200, необработанных API0. Причина окончательно не установлена.

По решению «зафикисруйте сценарий с 12px отклонением и идем дальше» дальнейшая отдельная диагностика MANAGER-сценария остановлена. Статус **OPEN / DEFERRED_BY_OWNER**, case не PASS. Максимальный FUNCTIONAL — PASS_WITH_ACCEPTED_EXCEPTION. Это решение не покрывает другие ошибки, UI-замечания и выпуск.

### Новый OWNER-сценарий: исправить до приёмки

На R6-r6 возникло отдельное воспроизведение: OWNER, первый risk301/conversation601/opportunity401,1128→1140. Владелец на уточнение ответил **«Исправить перед приёмкой»**; исключение MANAGER не расширяется. [Решение](OWNER-R6-R6-OWNER-SCROLL-FIX.md). Exact trace отсутствует; текущая гипотеза late layout/scroll anchoring ещё не доказана. R6-r7 отключает native browser anchoring на корне ленты. Store/timing/геометрия не менялись. Авторский complete OWNER на1440/834/390 и новый native в3проектах PASS;1440 возвраты1128→1128/2528→2528. Root проверил, что runtime diff — только style и комментарий. Старый MANAGER не запускался. См. lead/r6-r7/HANDOFF.md: в causal controls есть timing limitation, поэтому независимые TEST/FUNCTIONAL/UI текущего снимка обязательны.

Ошибки QA-selection/устаревших локаторов сохранены отдельно: диагностический файл был ошибочно выбран и остановился на ENOENT до переходов; правильные восемь dialogs и два Cancel retake PASS. Девять route/secondary cases не были выбраны, F08 locator ambiguous не дошёл до проверки возврата. Это пробелы проверки, не PASS и не ошибки runtime. Перед следующим START Lead проверит mapping/counts.

## Отдельно: stage и границы доказательств

Сохранённая GET-only проверка24.11 через существующий proxy: OpenAPI200, SHA256 `adce4faa8f3b651f0bc7d4cb1a0af8a390cb4cce26ab95239b58b9080b6ef449` совпадает с локальным; auth/me401, live200, ready404. Evidence: stage/readonly-metadata.json. Revision, миграция/schema, каталог Growth2 и live business scenarios **UNVERIFIED**: авторизованной stage-сессии нет. Локальные mock-проверки учитываются отдельно. Реальные VK/TG/email, сбросы лимитов и миграции не выполнялись.

F08 exact только desktop; 834/390 — fit/pattern. Для TG16-step нет точного принятого V2 кадра: exact geometry UNVERIFIED, общие controls проверяются как PATTERN. Неподдержанные API timers/status counts/monthly usage/7-day revenue/community summary не выдумываются. Исторический полный R5:1526 PASS/10 Analytics FAIL/40 старых SKIP; общий CI green не заявляется.

Локальная независимая приёмка завершена в порядке TEST → FUNCTIONAL → visual-review. Verdict и состав реально просмотренных пар: `visual/R6-r8-VERDICT.json`, протокол: `visual/R6-r8-REPORT.md`. Следующий обязательный шаг перед выпуском — финальный CI с полной E2E-матрицей и авторизованная стендовая проверка неподтверждённых сценариев. Production/push/merge/deploy требуют отдельного поручения.


## Итоговая фиксация

QA завершил проверку хешей и освободил снимок25.11 в00:06:05UTC:824 inputs/927 references/51 author drivers и extra5 capture inputs/261 compiled files совпадают, новых/удалённых inputs нет.766 evidence files закреплены и повторно сверены. Источник снимка остаётся `r6-r8/snapshot.json` SHA35f74f1303348651924d35eb47925b64c5367c904056f6423032e50029376d36. Общий финальный пакет: `qa/r6-r8/FINAL-DELIVERY.json` SHA7219c610a15363c10bb6ad7ee56c21ca2327304a6117b9b9b0df6e91b6cb8fb6; освобождение: `qa/r6-r8/SOURCE-HOLD-RELEASE.json` SHA76ea82a5d805768b14db40ff0d14716f6845f9859e2b2cc3fb2582e268c54ced. Временный QA-preview4320 остановлен(exit130), lsof подтверждает свободный порт; существующие4173/4178 не затронуты. Незакоммиченные изменения сохранены. Полная CI-матрица, авторизованный stage и отдельное решение о выпуске остаются следующими шагами.
