# Радар, риск и Диалоги V2

lidradar-frontend · gpt-6.1-sol / medium

Рабочий frontend — /Users/aleksandrkisler/Develop/LidradarWorksapce/Lidradar-front. Соседний backend — /Users/aleksandrkisler/Develop/LidradarWorksapce/Lidradar. Прочитай frontend AGENTS.md, backend AGENTS.md и общий docs/engineering/AGENT-WORKFLOW.md в backend. Источник объёма и точных критериев — /Users/aleksandrkisler/Develop/LidradarWorksapce/Lidradar/docs/product/plans/2026-11-24-vk-tariffs-frontend-handoff.md. Источник принятых кадров, ссылок и экспортов — /Users/aleksandrkisler/Develop/LidradarWorksapce/Lidradar/artifacts/vk-tariffs-design/2026-11-23-r1/FOUNDER-REVIEW.md. Для реализации дизайна используй figma-design-to-code и проверенные экспорты. Перед первой правкой сопоставь исходный экран и эталон того же состояния и размера. Сохраняй незакоммиченные изменения и действующие сценарии.

Задача 3 и задача 5 на её экранах. Реализуй редизайн ленты и детали риска, списка диалогов и переписки. Покажи канал, подключение и точку по D4; из риска открывай связанную внутреннюю переписку по ID. Восстанавливай фильтр, поиск и позицию. Обработай недоступность и повтор. Проверь обе роли и двух одноимённых клиентов.

В твоей записи только src/pages/{radar,risk,conversations}, src/widgets/{radar-summary,risk-workspace,conversation-list,conversation-thread}, src/entities/{risk,conversation}, тематические компоненты ленты риска и src/features/record-action для этого сценария. Только профильные тесты Радара и Диалогов. и /Users/aleksandrkisler/Develop/LidradarWorksapce/Lidradar-front/artifacts/frontend-v2/vk-tariffs-implementation/2026-11-24/radar-dialogs. Эталон: D4. Свой локальный браузер/preview — порт 4313. Снимок входов — ../inputs.json.

Работай вместе с другими авторами, сохраняй их правки. Перед изменением общих primitives, глобальных стилей, общей фикстуры или чужого файла сообщи Lead. Для задачи 5 запиши перечень до правок. Реализуй, выполни адресные тесты, typecheck, проверь браузер и верни изменения, ссылки на evidence и честное покрытие. Node из .nvmrc. Не запускай дополнительных агентов, push или deploy.

Работа ведётся в текущей копии frontend. Для общего перехода из Интеграций использовать именованный маршрут settings-tariff с query from=integrations, маршрут и проверка полномочий принадлежат автору тарифов. На возврате открывается разрешённый раздел в той же организации, а собственный черновик контролирует вызывающий раздел. Автор Интеграций и автор тарифов сверяют этот путь вместе. Для F08-05 действует согласованное в макете поведение: показать обе причины отказа и дать выбрать совместимый тариф. Расширение прав и выпуск серверной миграции требуют отдельных решений.


## Lead · запуск 24.11.2026

Текущая копия и ветка сохранены по прямому поручению владельца. Baseline: `../baseline-inputs.json`, сверка прежнего checkpoint: `../baseline-check.json`. До любых runtime-правок создай `v2-block-map.md`: экран → все блоки без отдельного макета → утверждённый аналог V2 на том же адаптиве. Сохрани before browser PNG и укажи exact reference + SHA; просмотри оба изображения. Используй figma-design-to-code, get_design_context с screenshot; соблюдай file session. Предыдущие PASS не переносить. Shared primitives, глобальный CSS, lockfile, generated API, fixtures/api.ts и STATUS пишет только Lead. На своём порту допускается отдельный Playwright driver, не общий preview. Не запускай полный suite параллельно; адресные unit допустимы. По окончании передай ownership Lead. Отдельно сообщи Story IDs и gaps.
