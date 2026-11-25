# Решение владельца · D4 restore-scroll 12px · 25.11.2026

Прямое поручение пользователя после сообщения о 12px расхождении:

> зафикисруйте сценарий с 12px отклонением и идем дальше

Lead фиксирует ограниченное решение: прекратить дальнейшую диагностику/исправление этого сценария в текущем раунде, оставить открытый defect и продолжить независимые проверки/визуальную приёмку. Не считать сценарий исправленным или его assertion PASS; не менять1px/timings/baselines/skips. Это owner-accepted deferral только данного расхождения, не waiver других ошибок.

Сценарий: current frozen R6-r4 SHA256 cff124dbe655393a1fc3d80627e36e0b884fa270e7ad529f5de2df604fd20932, local immutable production/preprod, MANAGER/1440/natural30records/two same-name clients. FirstID3011128→1128; secondID302 nativepointer+click2528→returned2540, delta+12px, strictallowed≤1px FAIL. Query/search/IDs/tenant/noWrites совпадают; complete opportunities401/402200/unhandled0. Fonts loaded; новый readonly trace подтверждает organization/locations/summary/feed responses завершены113–129ms доbaseline, pendingmetadata гипотеза не подтверждена. Source/runtime cause не исправлена и не установлена окончательно. HMR/dev completefixture pass не перекрывает immutable FAIL.

Evidence: qa/r6-r4 current completeD4 logs/traces/positions и итоговый findings/exception ledger QA. Исторические R6-r3 missing402fixture и предыдущие опровергнутые font/pointer гипотезы сохраняются отдельно, не используются для оправдания current12px.

Статус: OPEN / DEFERRED_BY_OWNER. Остальной applicable FUNCTIONAL оценивается отдельно; итог максимум PASS_WITH_ACCEPTED_EXCEPTION, не полный FUNCTIONAL PASS. Visual может продолжаться по этому прямому решению владельца после завершения остальных обязательных FUNCTIONAL checks. Независимый UI reviewer должен знать об исключении; оно не освобождает от осмотра longpages/sidebar/3width/двух IDs и не превращает визуальные расхождения в PASS. FullCI по-прежнему NOT RUN вR6 и mandatory передвыпуском; no backend/Figma/production/push/merge/deploy.
