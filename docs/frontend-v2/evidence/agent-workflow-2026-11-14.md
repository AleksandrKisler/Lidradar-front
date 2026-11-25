# Codex · Общий workflow и 11 ролей · 14.11.2026

Поручение владельца: собрать общий workflow, согласованные AGENTS.md frontend и
backend и конфиги 11 ролей. Код приложения не менять. Story IDs: N/A;
критерии настройки AC-SETUP-01…07 приведены в QA brief.

## Результат

- Канон процесса и общий brief: backend docs/engineering/AGENT-WORKFLOW.md,
  AGENT-TASK-BRIEF.md. Два согласованных AGENTS.md.
- 11 профилей в каждом `.codex/agents/`, backend — канон, frontend — идентичная
  копия. `.codex/config.toml` одинаковый: Sol/medium, до 3 субагентов + Lead.
- Есть Product Analyst/Designer, Frontend/Backend, QA/Visual, Release Manager,
  DevOps, Explorer, Expert и Lead. Expert только по явному запросу.
- Старый frontend worker архивирован в `legacy-codex/lidradar-worker.toml`;
  его назначение перешло к `lidradar-frontend`. Active startup docs обновлены.
- Backend auto Astral заменён явным процессом; старый запрет реализации Codex
  в RELEASE-SCOPE согласован с решением владельца 29.10.2026. API-пределы прежние.
- Приложение, продуктовые тесты, API, CI, Figma, production и глобальные
  Codex permissions/auth/provider не менялись. Push/merge/deploy не выполнялись.

## Снимок и сохранность

Snapshot: `agent-workflow-2026-11-14-r1`, 36 frozen inputs, включая новые файлы.

- frontend HEAD: `e6da3c7af24a8a3ae96bb6a35f2b69dbbc2d193d`.
- backend HEAD: `d166b374ad99861f44a0673c0ecb3cb261619dbc`.

Artifacts: `artifacts/frontend-v2/agent-workflow/2026-11-14/` в frontend:
`baseline.json`, `manifest-r1.json`, `scope-check.json`, briefs, `qa-report.md`.
STATUS и этот отчёт — выходные документы, исключённые из frozen inputs.
Сравнение исходного baseline (905 frontend / 1103 backend несекретных файлов)
не выявило изменений вне согласованных путей. Чужие изменения сохраняются;
`.env.example` не редактировался. Секретные env в manifest не включались.

## Выполненные проверки

| Проверка                                                                          | Результат                                                                      |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `python3 ../Lidradar/docs/engineering/validate_agent_setup.py` из frontend        | exit 0: 11+11 TOML, names/models/effort, max3, зеркала, локальные link targets |
| `git diff --check` в обоих repo                                                   | exit 0 / exit 0                                                                |
| `ast.parse` validator и scope/hash comparison                                     | exit 0                                                                         |
| `codex --version`                                                                 | exit 0, 0.167.0-alpha.3.2                                                      |
| `codex app-server --strict-config --print-startup-config >/dev/null` в обоих repo | exit 0 / exit 0                                                                |

CLI выдал неблокирующее предупреждение о невозможности создать PATH aliases
в sandbox. Startup output содержит appServerVersion/configRequirements;
это проверка запуска/strict config, не доказательство обнаружения всех ролей.
Полный startup config не сохранялся и не выводился.

Независимые SETUP TEST / SETUP FUNCTIONAL: **PASS / PASS**, findings нет.
QA подтвердил все 36 hashes/HEAD до и после, сохранность 2008 baseline inputs,
оригинала STATUS и архива worker. Валидатор и diff check: exit 0; шесть негативных
сценариев на временных копиях в /tmp отвергнуты. Отчёт: `qa-report.md`, логи:
`qa-logs/` в указанном каталоге artifacts.
Продуктовые TEST / FUNCTIONAL / UI: N/A, приложение не менялось.

## Ограничения и следующий шаг

Вызов всех 11 профилей/моделей не выполнялся. Открытый чат может хранить прежний
каталог; для применения изменений начать новую сессию в доверенном repo и
проверить фактические роли/модели. Конфигурация не означает запуск разработки.
Полный RG-DOCS и сборка производных материалов не заявляются: упомянутый старой
документацией `docs/notion/build.py` отсутствует в checkout. Проверка локальных
link targets не проверяет внешние URL, anchors или исторические release gates.
Следующее продуктовое поручение должно задать цель и scope; постоянных агентов,
дополнительных чатов, фоновых задач или автоматизаций эта настройка не создаёт.
