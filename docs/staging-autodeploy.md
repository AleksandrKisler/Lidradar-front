# Автодеплой frontend на stage

Решение владельца 31.10.2026: после локальной приёмки отправлять изменения в stage и автоматически собирать/выкатывать проверенную версию на stage. Production остаётся ручным отдельным выпуском. Это заменяет прежнее ограничение «стейдж только вручную» для frontend; backend/API и migrations не меняются.

## Поток

Feature → локальные TEST/FUNCTIONAL/UI по scope → merge stage → push stage → GitHub quality/builds/e2e/container → stage-deploy. Выкатывается конкретный github.sha последнего stage push. Устаревший SHA отвергается, очередь не прерывает уже идущий выпуск. Main/PR/workflow_dispatch автоматически ничего не выкатывают.

Браузерная матрица проверяет критичные бизнес-сценарии в Chromium для десктопа и WebKit для телефона. Три shard распределяют случаи без повторов. Стендовые проверки запускаются отдельно через `npm run test:stand`. `fail-fast: false` сохраняет отчёты каждого шарда при сбое. `--fail-on-flaky-tests` считает успешный retry ошибкой job. Выкладка зависит от успешного завершения всех трёх E2E jobs и остальных обязательных проверок.

История балансировки от 04.11.2026: три shard используют `PWTEST_SHARD_WEIGHTS=6:4:3` в закреплённом Playwright 1.63.0:690/460/345 случаев, всего1495 без пересечений. Прежний split6:4 на двух jobs превысил25мин во втором shard; его отменённый прогон не считается PASS. Три shard сохранили все проекты браузеров, workers2, retries, assertions, `--fail-on-flaky-tests` и лимит25мин. R8 завершил фактическую матрицу1455PASS/40предусмотренныхSKIP без retries/flaky; его stage-deploy отдельно отказал на disk preflight. Playwright выбирает непересекающиеся test groups; при обновлении runner нужно повторно сверять поддержку параметра и полный состав матрицы. Оценка длительности и успешные тесты не заменяют подтверждения stage-deploy точного SHA.

Серверный helper собирает только `lidradar-web` из точного коммита `origin/stage` и выполняет `docker compose up -d --no-deps --wait web`. Он держит общую блокировку `.release.lock`, проверяет место, свежесть резервной копии и готовность API. Ревизия уже работающего API может отличаться от backend checkout. Helper сверяет неизменность ID и образов всех остальных сервисов и применённой миграции. При сбое возвращает прежний здоровый образ только для `web`. Общий `release.sh` и миграции в этом потоке не запускаются.

Helper сам создаёт `/opt/lidradar/stage-web.compose.json` и при первом выпуске подключает его последним в `COMPOSE_FILE`. Файл задаёт только образ `web`. Остальные Compose-файлы, `LIDRADAR_VERSION` и значения `.env` сохраняются. Первое включение подхватывает образ работающего `web` для отката и выполняет реальное переключение, даже если в коммите менялись только deploy-инструменты. После этого обычный Compose читает сохранённый указатель, старый ручной override не нужен. Для выпуска backend на stage использовать отдельное поручение и сохранять управляемый web-конфиг в составе Compose.

## Одноразовая настройка

На stage есть исходящие deploy_lidradar/deploy_lidradar-front для чтения GitHub. Для входящей команды Actions нужен собственный ограниченный ключ. Не переносить общий личный ключ deploy или ключ production в GitHub.

1. Проверить локальный gh auth status. Установить проверенный `scripts/stage-deploy.py` на stage вне checkout как `/opt/lidradar/stage-deploy.py`, владелец `deploy`, режим `0700`. При обновлении заменить его атомарно под общей блокировкой выпуска и сохранить предыдущую версию. `backend/scripts/release-ssh.sh` не входит в этот процесс.
2. Создать отдельную пару Ed25519 на локальном Mac в защищённом временном каталоге. Приватную часть не печатать и не коммитить. Добавить только публичную часть в stage authorized_keys со строго таким префиксом:

   restrict,command="/opt/lidradar/stage-deploy.py" ssh-ed25519 <PUBLIC_KEY> lidradar-stage-actions

3. GitHub environment staging: разрешена только ветка stage, без ручного approval каждого stage deploy. Отдельные environment secrets: STAGING_SSH_KEY (приватная часть только этого ключа), STAGING_SSH_KNOWN_HOSTS (закреплённый ключ уже проверенного stage хоста). Не использовать ssh-keyscan как доверие без сверки отпечатка.
4. Variables environment staging: STAGING_SSH_HOST=168.222.202.72, STAGING_SSH_USER=deploy, STAGING_SSH_PORT=22. Repository variable `STAGING_AUTODEPLOY_ENABLED=true` включает job stage-deploy.
5. Проверить ограничения ключа: пустой запрос/status/shell/другой SHA отказываются. Допускается команда `deploy-web <sha40>` только для текущего коммита `origin/stage`. Успешное SSH-соединение проверяет доступ, фактическую выкладку подтверждают журнал `stage_web_deployed` и ревизия работающего образа.
6. После локальных gates и приёмки, проверки environment/ключа/known_hosts включить repository variable STAGING_AUTODEPLOY_ENABLED=true. Следующий push stage запустит полный GitHub CI; deployment начнётся только после успешных quality/builds/e2e/container для этого SHA. Первый выпуск допускается вручную через тот же forced command только для точного SHA с уже успешным CI; факт успеха фиксируется отдельно.

Secrets передавать gh secret set через stdin, не через argv и не в чат. Environment branch policies и обязательные CI checks не ослаблять. Если GitHub план не поддерживает нужный environment, это открытая зависимость, а не повод молча перенести секреты в широкую область.

## Заморозка релизного кандидата

После завершения текущей задачи настроек сохранить полный Git-visible snapshot, включая untracked исходники/тесты/evidence, исключив env/secrets и ignored artifacts. Создать обычные commits и annotated RC tag. Старые снимки/PNG/логи не переписывать. В stage интегрировать существующую историю CI/старой песочницы; не применять force push/reset/stash.

После RC tag — только точечные исправления с issue/воспроизведением/evidence и затронутыми проверками. Крупные изменения — после релиза. Новые фиксы отдельными commits и новыми RC tags, не amend/переназначение прежнего тега. Merge stage→main и production deploy по отдельному поручению после stage-приёмки.

## Проверка

Адресно выполнить `python3 -m unittest discover -s scripts/tests -p test_stage_deploy.py -v`. Финальные frontend gates описаны в `docs/frontend-v2/WORKFLOW.md`. После stage-deploy сверить OCI-ревизию `web`, ID контейнеров и образов остальных сервисов, внутреннюю готовность API и миграцию, публичные HTML и JS, Basic Auth и один разрешённый пользовательский сценарий.

Источники: backend scripts/release.sh, docs/runbooks/staging.md §9, ADR0065; https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments и https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency.
