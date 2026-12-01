---
hide:
  - navigation
---

# Калькулятор ректификации

<p style="margin:0 0 1rem;font-size:0.9rem;"><a href="../index.md">Главная</a> · <a href="../faq/faq.md">FAQ</a> · <a href="../glossary.md">Глоссарий</a></p>

<!-- CALCULATOR:START -->
<div class="calculator-page" id="app">
<div class="calc-toolbar">
<p class="calc-lead">Оценка плана ректификации: фракции, скорости и таймеры по профилю. Расчёт идеализирован (без нагрева, теплопотерь и стопов по ТД1) — это порядок величин и согласованность параметров, а не гарантия процесса.</p>
<button type="button" id="reset-all-btn" class="calc-reset" title="Сбросить все настройки к значениям по умолчанию">Сбросить всё</button>
</div>
<div class="calc-layout">
<nav class="calc-steps" aria-label="Шаги расчёта">
<a class="calc-step-link" href="#step-1"><span class="calc-step-num" aria-hidden="true">1</span>Сырьё</a>
<a class="calc-step-link" href="#step-2"><span class="calc-step-num" aria-hidden="true">2</span>Оборудование</a>
<a class="calc-step-link" href="#step-3"><span class="calc-step-num" aria-hidden="true">3</span>Фракции</a>
<a class="calc-step-link" href="#step-4"><span class="calc-step-num" aria-hidden="true">4</span>Проверка</a>
</nav>
<div class="calc-content">
<section class="calc-section" id="step-1" aria-labelledby="step-1-title">
<h2 class="calc-section-title" id="step-1-title"><span class="calc-step-num" aria-hidden="true">1</span>Сырьё</h2>
<p class="calc-section-goal">Что залито в куб и с какой мощностью греем.</p>
<div class="calc-fields">
<div class="calc-field"><label for="calc-volume">Объём заливки, л</label><input id="calc-volume" class="calc-input" data-path="volumeL" type="number" step="0.5" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-strength">Крепость сырца, % об.</label><input id="calc-strength" class="calc-input" data-path="strengthVol" type="number" step="0.1" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-power">Мощность нагрева, кВт</label><input id="calc-power" class="calc-input" data-path="powerKw" type="number" step="0.1" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-stabilization">Стабилизация, мин</label><input id="calc-stabilization" class="calc-input" data-path="stabilizationMin" type="number" step="1" inputmode="numeric"></div>
</div>
<p class="calc-issue-slot" data-issue-for="volumeL" aria-live="polite"></p>
<p class="calc-issue-slot" data-issue-for="strengthVol" aria-live="polite"></p>
<p class="calc-issue-slot" data-issue-for="powerKw" aria-live="polite"></p>
<p class="calc-issue-slot" data-issue-for="stabilizationMin" aria-live="polite"></p>
<dl class="calc-readout">
<div class="calc-readout-item"><dt>АС в кубе</dt><dd data-result="analytics.totalAS"></dd></div>
<div class="calc-readout-item"><dt>T кипения в кубе</dt><dd data-result="analytics.boilingTemp"></dd></div>
</dl>
<p class="calc-hint">АС = объём × крепость; T кипения — по кривой кипения куба при 1 атм.</p>
</section>
<section class="calc-section" id="step-2" aria-labelledby="step-2-title">
<h2 class="calc-section-title" id="step-2-title"><span class="calc-step-num" aria-hidden="true">2</span>Оборудование</h2>
<p class="calc-section-goal">Пропускная способность клапанов и периоды SSVC. Открытие клапана рассчитывается, а не вводится.</p>
<fieldset class="calc-fieldset">
<legend>Пропускная способность клапанов, мл/ч</legend>
<div class="calc-fields">
<div class="calc-field"><label for="calc-bw-heads">Клапан голов</label><input id="calc-bw-heads" class="calc-input" data-path="ssvcSettings.valve_bw.0" type="number" step="100" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-bw-hearts">Клапан тела</label><input id="calc-bw-hearts" class="calc-input" data-path="ssvcSettings.valve_bw.1" type="number" step="100" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-bw-third">Клапан 3 (подголовники/хвосты)</label><input id="calc-bw-third" class="calc-input" data-path="ssvcSettings.valve_bw.2" type="number" step="100" inputmode="numeric"></div>
</div>
<p class="calc-issue-slot" data-issue-for="ssvcSettings.valve_bw" aria-live="polite"></p>
</fieldset>
<fieldset class="calc-fieldset">
<legend>Периоды SSVC, с</legend>
<div class="calc-fields">
<div class="calc-field"><label for="calc-period-heads">Головы</label><input id="calc-period-heads" class="calc-input" data-path="ssvcSettings.heads.1" type="number" step="1" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-period-late">Подголовники</label><input id="calc-period-late" class="calc-input" data-path="ssvcSettings.late_heads.1" type="number" step="1" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-period-hearts">Тело</label><input id="calc-period-hearts" class="calc-input" data-path="ssvcSettings.hearts.1" type="number" step="1" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-period-tails">Хвосты</label><input id="calc-period-tails" class="calc-input" data-path="ssvcSettings.tails.1" type="number" step="1" inputmode="numeric"></div>
</div>
</fieldset>
<table class="calc-table">
<caption>Расчётное открытие клапана</caption>
<thead><tr><th scope="col">Стадия</th><th scope="col">Открытие, с</th></tr></thead>
<tbody>
<tr><th scope="row">Головы</th><td data-result="ssvcSettings.heads.0"></td></tr>
<tr><th scope="row">Подголовники</th><td data-result="ssvcSettings.late_heads.0"></td></tr>
<tr><th scope="row">Тело</th><td data-result="ssvcSettings.hearts.0"></td></tr>
<tr><th scope="row">Хвосты</th><td data-result="ssvcSettings.tails.0"></td></tr>
</tbody>
</table>
<p class="calc-hint">Открытие = требуемая доля периода при выбранной скорости; если оно не влезает в период или лимит 99,9 с, модель сообщает ошибку ниже.</p>
</section>
<section class="calc-section" id="step-3" aria-labelledby="step-3-title">
<h2 class="calc-section-title" id="step-3-title"><span class="calc-step-num" aria-hidden="true">3</span>Фракции</h2>
<p class="calc-section-goal">Доли задаются в % от АС и означают одно и то же для всех фракций. Клапан 3 — подголовники или хвосты.</p>
<div class="calc-fractions">
<article class="calc-fraction">
<header class="calc-fraction-head"><h3>Головы</h3><label class="calc-switch"><input type="checkbox" data-path="heads.enabled"> включены</label></header>
<div class="calc-fraction-body">
<div class="calc-field"><label for="calc-heads-percent">Доля, % от АС</label><input id="calc-heads-percent" class="calc-input" data-path="heads.percent" type="number" step="0.5" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-heads-cycles">Циклы полного испарения АС</label><input id="calc-heads-cycles" class="calc-input" data-path="heads.targetCycles" type="number" step="0.1" placeholder="Авто (2)" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-heads-flow">Скорость, мл/ч</label><input id="calc-heads-flow" class="calc-input" data-path="heads.targetFlowMlh" type="number" step="1" placeholder="Авто" inputmode="numeric"></div>
</div>
<p class="calc-issue-slot" data-issue-for="heads.percent" aria-live="polite"></p>
<dl class="calc-fraction-results">
<div><dt>Объём</dt><dd data-result="analytics.fractions.headsMl"></dd></div>
<div><dt>Скорость</dt><dd><span data-result="analytics.flows.heads"></span><span class="calc-strike" data-result="analytics.flows.heads_final"></span></dd></div>
<div><dt>Время</dt><dd data-result="analytics.timers.heads"></dd></div>
<div><dt>Полное испарение АС</dt><dd data-result="analytics.oneCycleTime"></dd></div>
</dl>
</article>
<article class="calc-fraction">
<header class="calc-fraction-head"><h3>Подголовники</h3><label class="calc-switch"><input type="checkbox" data-path="late_heads.enabled"> включены</label></header>
<div class="calc-fraction-body">
<div class="calc-field"><label for="calc-late-percent">Доля, % от АС</label><input id="calc-late-percent" class="calc-input" data-path="late_heads.percent" type="number" step="0.5" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-late-flow">Скорость, мл/ч</label><input id="calc-late-flow" class="calc-input" data-path="late_heads.targetFlowMlh" type="number" step="1" placeholder="Авто (КПН≈15)" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-late-kpn">Целевой КПН подголовников</label><input id="calc-late-kpn" class="calc-input" data-path="late_heads.targetRefluxRatio" type="number" step="0.5" min="0" placeholder="15" inputmode="decimal"></div>
</div>
<p class="calc-issue-slot" data-issue-for="late_heads.percent" aria-live="polite"></p>
<dl class="calc-fraction-results">
<div><dt>Объём</dt><dd data-result="analytics.fractions.lateHeadsMl"></dd></div>
<div><dt>Скорость</dt><dd><span data-result="analytics.flows.late_heads"></span><span class="calc-strike" data-result="analytics.refluxRatio.late_heads"></span></dd></div>
<div><dt>Время</dt><dd data-result="analytics.timers.late_heads"></dd></div>
</dl>
<p class="calc-hint">Авто: скорость = объём пара при текущей мощности ÷ (КПН + 1) — меньше мощность, медленнее отбор. Ориентир по литературе: 300–1000 мл/ч для колонн 1,5–2″ при 1,5–3 кВт; КПН 10–20 — медленная промывка насадки, 5–8 — ближе к скорости тела. Диаметр колонны модель не учитывает: он ограничивает мощность по захлёбу, а не отбор.</p>
</article>
<article class="calc-fraction">
<header class="calc-fraction-head"><h3>Тело</h3></header>
<div class="calc-fraction-body">
<div class="calc-field"><label for="calc-hearts-percent">Доля, % от АС</label><input id="calc-hearts-percent" class="calc-input" data-path="hearts.percent" type="number" step="0.5" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-hearts-finish">Температура в кубе при завершении, °C</label><input id="calc-hearts-finish" class="calc-input" data-path="ssvcSettings.hearts_finish_temp" type="number" step="0.1" placeholder="0 = по %" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-hearts-flow">Скорость, мл/ч</label><input id="calc-hearts-flow" class="calc-input" data-path="hearts.targetFlowMlh" type="number" step="1" placeholder="Авто (R≈3.5)" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-hearts-decrement">Снижение при стопе, %</label><input id="calc-hearts-decrement" class="calc-input" data-path="ssvcSettings.decrement" type="number" step="1" min="0" max="100" inputmode="numeric"></div>
</div>
<p class="calc-issue-slot" data-issue-for="hearts.percent" aria-live="polite"></p>
<dl class="calc-fraction-results">
<div><dt>Объём</dt><dd data-result="analytics.fractions.heartsMl"></dd></div>
<div><dt>Скорость</dt><dd><span data-result="analytics.flows.hearts"></span><span class="calc-strike" data-result="analytics.flows.hearts_final"></span></dd></div>
<div><dt>Средняя скорость</dt><dd data-result="analytics.flows.hearts_avg"></dd></div>
<div><dt>Время</dt><dd data-result="analytics.timers.hearts"></dd></div>
</dl>
<p class="calc-hint">Стопы по ТД1 и повторные предекременты не моделируются: реальное время тела ≥ расчётного, декремент влияет только на контроллер.</p>
</article>
<article class="calc-fraction">
<header class="calc-fraction-head"><h3>Хвосты</h3><label class="calc-switch"><input type="checkbox" data-path="tails.enabled"> включены</label></header>
<div class="calc-fraction-body">
<div class="calc-field"><label for="calc-tails-percent">Доля, % от АС</label><input id="calc-tails-percent" class="calc-input" data-path="tails.percent" type="number" step="0.5" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-tails-flow">Скорость, мл/ч</label><input id="calc-tails-flow" class="calc-input" data-path="tails.targetFlowMlh" type="number" step="1" placeholder="Авто" inputmode="numeric"></div>
</div>
<p class="calc-issue-slot" data-issue-for="tails.percent" aria-live="polite"></p>
<dl class="calc-fraction-results">
<div><dt>Объём</dt><dd data-result="analytics.fractions.tailsMl"></dd></div>
<div><dt>Скорость</dt><dd><span data-result="analytics.flows.tails"></span><span class="calc-strike" data-result="analytics.refluxRatio.tails"></span></dd></div>
<div><dt>Время</dt><dd data-result="analytics.timers.tails"></dd></div>
</dl>
</article>
</div>
<div class="calc-secondary">
<h3 class="calc-secondary-title">Формула, гистерезис и предекремент</h3>
<p class="calc-section-goal">Служебные поля SSVC для настройки устройства. Расчёт показывает, когда снижение скорости реально начнётся.</p>
<div class="calc-fields">
<div class="calc-field"><label for="calc-formula">Режим снижения</label><select id="calc-formula" class="calc-input" data-path="ssvcSettings.formula"><option value="0">Выкл</option><option value="1">Формула</option><option value="2">Авто 92+</option></select></div>
<div class="calc-field"><label for="calc-formula-start">Начало формулы, °C</label><input id="calc-formula-start" class="calc-input" data-path="ssvcSettings.formula_start_temp" type="number" step="0.1" min="84" max="100" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-first-predec">Ожидаемая T первого предекремента, °C</label><input id="calc-first-predec" class="calc-input" data-path="planning.firstPredecTd2" type="number" step="0.1" min="92" max="99" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-hyst">Гистерезис, °C</label><input id="calc-hyst" class="calc-input" data-path="ssvcSettings.hyst" type="number" step="0.01" min="0" max="50" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-predec">Предекремент</label><select id="calc-predec" class="calc-input" data-path="ssvcSettings.predec"><option value="0">Выкл</option><option value="7">0,07 °C</option><option value="13">0,13 °C</option></select></div>
</div>
<dl class="calc-fraction-results">
<div><dt>Формула</dt><dd><span data-result="analytics.formula.start"></span> → <span data-result="analytics.formula.end"></span></dd></div>
<div id="an-formula-drop"><dt>Снижение на предекременте</dt><dd data-result="analytics.formula.initialDropPct"></dd></div>
</dl>
<p class="calc-hint">Оценка: линейное снижение от начала формулы до 99 °C; в «Авто 92+» начало фиксировано на 92 °C. Для 0,07 °C нужен гистерезис ≥ 0,12 °C, для 0,13 °C — ≥ 0,18 °C.</p>
</div>
</section>
<section class="calc-section" id="step-4" aria-labelledby="step-4-title">
<h2 class="calc-section-title" id="step-4-title"><span class="calc-step-num" aria-hidden="true">4</span>Проверка и результат</h2>
<p class="calc-section-goal">Сводка плана и предупреждения модели: что получится и что стоит поправить.</p>
<div id="fraction-warning" class="calc-warning" role="status" aria-live="polite"></div>
<div id="protection-warning" class="calc-warning" role="status" aria-live="polite" aria-atomic="true"></div>
<ul id="calc-issues" class="calc-issues" aria-live="polite"></ul>
<dl class="calc-totals">
<div><dt>Общий АС</dt><dd data-result="analytics.totalAS"></dd></div>
<div><dt>Время этапов</dt><dd data-result="analytics.timers.total_process"></dd></div>
<div><dt>Остаток в кубе</dt><dd data-result="analytics.residueMl"></dd></div>
<div><dt>Крепость остатка</dt><dd data-result="analytics.residualFortress"></dd></div>
<div><dt>Стабилизация</dt><dd data-result="analytics.stabilizationSec"></dd></div>
</dl>
<p class="calc-hint">Время этапов не включает нагрев куба. Допущения: пар стадии имеет крепость продукта (96 % об., хвосты — заданная крепость, 45 % об. по умолчанию), давление 1 атм, потерь тепла нет.</p>
</section>
</div>
<aside class="calc-summary" aria-labelledby="calc-summary-title">
<h2 class="calc-summary-title" id="calc-summary-title">Сводка</h2>
<dl class="calc-summary-list">
<div><dt>АС</dt><dd data-result="analytics.totalAS"></dd></div>
<div><dt>Время</dt><dd data-result="analytics.timers.total_process"></dd></div>
<div><dt>Остаток</dt><dd data-result="analytics.residueMl"></dd></div>
<div><dt>Крепость остатка</dt><dd data-result="analytics.residualFortress"></dd></div>
</dl>
<p id="calc-issues-summary" class="calc-summary-note" aria-live="polite">Без предупреждений</p>
</aside>
</div>
</div>
<!-- CALCULATOR:END -->
