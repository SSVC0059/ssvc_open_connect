---
hide:
  - navigation
---

# Калькулятор ректификации

<p style="margin:0 0 1rem;font-size:0.9rem;"><a href="../index.md">Главная</a> · <a href="../faq/faq.md">FAQ</a> · <a href="../glossary.md">Глоссарий</a></p>

<!-- CALCULATOR:START -->
<div class="calculator-page" id="app">
<div class="calc-layout">
<aside class="calc-rail">
<nav class="calc-steps" aria-label="Шаги расчёта">
<a class="calc-step-link is-active" href="#step-1" data-step-link="step-1" aria-current="step"><span class="calc-step-num" aria-hidden="true">1</span><span class="calc-step-text"><span class="calc-step-name">Сырьё</span><span class="calc-step-sub">объём и крепость</span></span></a>
<a class="calc-step-link" href="#step-2" data-step-link="step-2"><span class="calc-step-num" aria-hidden="true">2</span><span class="calc-step-text"><span class="calc-step-name">Оборудование</span><span class="calc-step-sub">клапаны и периоды</span></span></a>
<a class="calc-step-link" href="#step-3" data-step-link="step-3"><span class="calc-step-num" aria-hidden="true">3</span><span class="calc-step-text"><span class="calc-step-name">Фракции</span><span class="calc-step-sub">доли и режимы</span></span></a>
<a class="calc-step-link" href="#step-4" data-step-link="step-4"><span class="calc-step-num" aria-hidden="true">4</span><span class="calc-step-text"><span class="calc-step-name">Проверка</span><span class="calc-step-sub">итоги и предупреждения</span></span></a>
</nav>
</aside>
<div class="calc-content">
<section class="calc-section" id="step-1" aria-labelledby="step-1-title">
<h2 class="calc-section-title" id="step-1-title"><span class="calc-step-num" aria-hidden="true">1</span>Сырьё</h2>
<p class="calc-section-goal">Что залито в куб и с какой мощностью греем.</p>
<div class="calc-fields">
<div class="calc-field"><label for="calc-volume">Объём заливки, л</label><input id="calc-volume" class="calc-input" data-path="volumeL" type="number" step="0.5" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-strength">Крепость сырца, % об.</label><input id="calc-strength" class="calc-input" data-path="strengthVol" type="number" step="0.1" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-power">Мощность нагрева, кВт</label><input id="calc-power" class="calc-input" data-path="powerKw" type="number" step="0.1" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-stabilization">Стабилизация, мин:с</label><div class="calc-minsec"><input id="calc-stabilization" class="calc-input" data-path="stabilizationMin" type="number" step="1" min="0" max="300" inputmode="numeric" aria-label="Минуты"><span aria-hidden="true">:</span><input id="calc-stabilization-sec" class="calc-input" type="number" step="1" min="0" max="59" inputmode="numeric" aria-label="Секунды"></div></div>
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
<section class="calc-section" id="step-2" aria-labelledby="step-2-title" hidden>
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
<div class="calc-field"><label for="calc-period-heads">Головы</label><input id="calc-period-heads" class="calc-input" data-path="ssvcSettings.heads.1" type="number" step="1" min="1" max="999" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-period-late">Подголовники</label><input id="calc-period-late" class="calc-input" data-path="ssvcSettings.late_heads.1" type="number" step="1" min="1" max="999" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-period-hearts">Тело</label><input id="calc-period-hearts" class="calc-input" data-path="ssvcSettings.hearts.1" type="number" step="1" min="1" max="999" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-period-tails">Хвосты</label><input id="calc-period-tails" class="calc-input" data-path="ssvcSettings.tails.1" type="number" step="1" min="1" max="999" inputmode="numeric"></div>
</div>
<p class="calc-hint">Вводится только период. Открытие клапана программа рассчитывает из скорости отбора и пропускной способности — результат показан в таблице ниже. Короткий период — частые импульсы и грубее шаг расхода; длинный — точнее дозирование, но заметнее пульсация отбора.</p>
</fieldset>
<fieldset class="calc-fieldset">
<legend>Давление и старт</legend>
<div class="calc-fields">
<div class="calc-field"><label for="calc-tank-mmhg">Разрежение в кубе, мм рт. ст.</label><input id="calc-tank-mmhg" class="calc-input" data-path="ssvcSettings.tank_mmhg" type="number" step="1" min="0" max="50" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-start-delay">Задержка старта, мин:с</label><output id="calc-start-delay" class="calc-input calc-output" data-result="ssvcSettings.start_delay" aria-live="off"></output></div>
</div>
<p class="calc-issue-slot" data-issue-for="ssvcSettings.tank_mmhg" aria-live="polite"></p>
<p class="calc-hint">Задержка старта вычисляется из стабилизации на шаге 1 и не вводится. Разрежение — уставка для SSVC, на расчёт плана не влияет.</p>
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
<section class="calc-section" id="step-3" aria-labelledby="step-3-title" hidden>
<h2 class="calc-section-title" id="step-3-title"><span class="calc-step-num" aria-hidden="true">3</span>Фракции</h2>
<p class="calc-section-goal">Доли задаются в % от АС и означают одно и то же для всех фракций. Клапан 3 — подголовники или хвосты.</p>
<div class="calc-tabs" role="tablist" aria-label="Фракции" data-fraction-tabs>
<button type="button" class="calc-tab is-active" role="tab" id="frac-tab-heads" aria-controls="frac-panel-heads" aria-selected="true" data-fraction-tab="heads"><span class="calc-tab-name">Головы</span><span class="calc-tab-value" data-fraction-percent="heads"></span></button>
<button type="button" class="calc-tab" role="tab" id="frac-tab-late" aria-controls="frac-panel-late" aria-selected="false" tabindex="-1" data-fraction-tab="late_heads"><span class="calc-tab-name">Подголовники</span><span class="calc-tab-value" data-fraction-percent="late_heads"></span></button>
<button type="button" class="calc-tab" role="tab" id="frac-tab-hearts" aria-controls="frac-panel-hearts" aria-selected="false" tabindex="-1" data-fraction-tab="hearts"><span class="calc-tab-name">Тело</span><span class="calc-tab-value" data-fraction-percent="hearts"></span></button>
<button type="button" class="calc-tab" role="tab" id="frac-tab-tails" aria-controls="frac-panel-tails" aria-selected="false" tabindex="-1" data-fraction-tab="tails"><span class="calc-tab-name">Хвосты</span><span class="calc-tab-value" data-fraction-percent="tails"></span></button>
</div>

<div class="calc-fraction-panel" id="frac-panel-heads" role="tabpanel" aria-labelledby="frac-tab-heads" data-fraction-panel="heads">
<div class="calc-fraction-head"><h3>Головы</h3></div>
<div class="calc-fraction-body">
<div class="calc-field"><label for="calc-heads-percent">Доля голов, % от АС</label><input id="calc-heads-percent" class="calc-input" data-path="heads.percent" type="number" step="0.5" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-heads-cycles">Циклы полного испарения АС</label><input id="calc-heads-cycles" class="calc-input" data-path="heads.targetCycles" type="number" step="1" min="0" placeholder="Авто (2)" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-heads-flow">Желаемая скорость голов, мл/ч</label><input id="calc-heads-flow" class="calc-input" data-path="heads.targetFlowMlh" type="number" step="1" min="0" placeholder="Авто" inputmode="numeric"></div>
</div>
<p class="calc-issue-slot" data-issue-for="heads.percent" aria-live="polite"></p>
<dl class="calc-fraction-results">
<div><dt>Объём</dt><dd data-result="analytics.fractions.headsMl"></dd></div>
<div><dt>Скорость</dt><dd><span data-result="analytics.flows.heads"></span><span class="calc-strike" data-result="analytics.flows.heads_final"></span></dd></div>
<div><dt>Время</dt><dd data-result="analytics.timers.heads"></dd></div>
<div><dt>Полное испарение АС</dt><dd data-result="analytics.oneCycleTime"></dd></div>
</dl>
</div>

<div class="calc-fraction-panel" id="frac-panel-late" role="tabpanel" aria-labelledby="frac-tab-late" data-fraction-panel="late_heads" hidden>
<div class="calc-fraction-head"><h3>Подголовники</h3><label class="calc-switch"><input type="checkbox" data-path="late_heads.enabled"> включены</label></div>
<div class="calc-fraction-body">
<div class="calc-field"><label for="calc-late-percent">Доля, % от АС</label><input id="calc-late-percent" class="calc-input" data-path="late_heads.percent" type="number" step="0.5" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-late-flow">Скорость, мл/ч</label><input id="calc-late-flow" class="calc-input" data-path="late_heads.targetFlowMlh" type="number" step="1" placeholder="Авто (КПН≈15)" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-late-kpn">Целевой КПН подголовников</label><input id="calc-late-kpn" class="calc-input" data-path="late_heads.targetRefluxRatio" type="number" step="0.5" min="0" placeholder="15" inputmode="decimal"></div>
</div>
<p class="calc-issue-slot" data-issue-for="late_heads.percent" aria-live="polite"></p>
<dl class="calc-fraction-results">
<div><dt>Объём</dt><dd data-result="analytics.fractions.lateHeadsMl"></dd></div>
<div><dt>Скорость</dt><dd data-result="analytics.flows.late_heads"></dd></div>
<div><dt>Время</dt><dd data-result="analytics.timers.late_heads"></dd></div>
</dl>
<p class="calc-hint">Авто: скорость = объём пара при текущей мощности ÷ (КПН + 1) — меньше мощность, медленнее отбор.</p>
<details class="calc-reference">
<summary>Ориентиры отбора по колоннам</summary>
<table class="calc-reference-table">
<thead><tr><th scope="col">Колонна</th><th scope="col">Мощность</th><th scope="col">Отбор</th></tr></thead>
<tbody>
<tr><th scope="row">1,5–2″</th><td>1,5–3 кВт</td><td>300–1000 мл/ч</td></tr>
<tr><th scope="row">3″</th><td>4–6 кВт</td><td>700–2200 мл/ч</td></tr>
</tbody>
</table>
<p class="calc-hint">КПН 10–20 — медленная промывка насадки, 5–8 — ближе к скорости тела. КПН — отношение, поэтому от диаметра не зависит: диаметр ограничивает мощность по захлёбу, а мощность задаёт мл/ч. Строка 3″ — оценка по площади сечения.</p>
</details>
</div>

<div class="calc-fraction-panel" id="frac-panel-hearts" role="tabpanel" aria-labelledby="frac-tab-hearts" data-fraction-panel="hearts" hidden>
<div class="calc-fraction-head"><h3>Тело</h3></div>
<div class="calc-fraction-body">
<div class="calc-field"><label for="calc-hearts-percent">Доля тела, % от АС</label><input id="calc-hearts-percent" class="calc-input" data-path="hearts.percent" type="number" step="0.5" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-hearts-finish">Т куба (ТД2) при завершении, °C</label><input id="calc-hearts-finish" class="calc-input" data-path="ssvcSettings.hearts_finish_temp" type="number" step="0.1" placeholder="0 = по %" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-hearts-flow">Желаемая скорость тела, мл/ч</label><input id="calc-hearts-flow" class="calc-input" data-path="hearts.targetFlowMlh" type="number" step="1" min="0" placeholder="Авто (R≈3,5)" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-hearts-kpn">Целевой КПН тела</label><input id="calc-hearts-kpn" class="calc-input" data-path="hearts.targetRefluxRatio" type="number" step="0.1" min="0" placeholder="3,5" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-hearts-decrement">Декремент, %</label><input id="calc-hearts-decrement" class="calc-input" data-path="ssvcSettings.decrement" type="number" step="1" min="0" max="100" inputmode="numeric"></div>
</div>
<p class="calc-issue-slot" data-issue-for="hearts.percent" aria-live="polite"></p>
<dl class="calc-fraction-results">
<div><dt>Объём</dt><dd data-result="analytics.fractions.heartsMl"></dd></div>
<div><dt>Скорость</dt><dd><span data-result="analytics.flows.hearts"></span><span class="calc-strike" data-result="analytics.flows.hearts_final"></span></dd></div>
<div data-hide-if-same="analytics.flows.hearts|analytics.flows.hearts_avg"><dt>Средняя скорость</dt><dd data-result="analytics.flows.hearts_avg"></dd></div>
<div><dt>Время</dt><dd data-result="analytics.timers.hearts"></dd></div>
</dl>
<p class="calc-hint">Стопы по ТД1 и повторные предекременты не моделируются: реальное время тела ≥ расчётного, декремент влияет только на контроллер. Допустимые значения — целые от 0 до 100 % включительно, по контракту SSVC.</p>
<fieldset class="calc-fieldset calc-subfieldset">
<legend><label class="calc-switch"><input type="checkbox" data-path="ssvcSettings.extended_heads"> Сброс и снижение</label></legend>
<div class="calc-fields">
<div class="calc-field"><label for="calc-release-timer">Длительность сброса, с</label><input id="calc-release-timer" class="calc-input" data-path="ssvcSettings.release_timer" type="number" step="1" min="0" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-release-speed">Открытие при сбросе, с</label><input id="calc-release-speed" class="calc-input" data-path="ssvcSettings.release_speed" type="number" step="0.1" min="0" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-heads-final">Открытие в конце этапа голов, с</label><input id="calc-heads-final" class="calc-input" data-path="ssvcSettings.heads_final" type="number" step="0.1" min="0" inputmode="decimal"></div>
</div>
<p class="calc-hint">Поля работают только при включённом «Сбросе и снижении»: без него модель их не учитывает.</p>
</fieldset>
</div>

<div class="calc-fraction-panel" id="frac-panel-tails" role="tabpanel" aria-labelledby="frac-tab-tails" data-fraction-panel="tails" hidden>
<div class="calc-fraction-head"><h3>Хвосты</h3><label class="calc-switch"><input type="checkbox" data-path="tails.enabled"> включены</label></div>
<div class="calc-fraction-body">
<div class="calc-field"><label for="calc-tails-percent">Доля хвостов, % от АС</label><input id="calc-tails-percent" class="calc-input" data-path="tails.percent" type="number" step="0.5" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-tails-flow">Желаемая скорость хвостов, мл/ч</label><input id="calc-tails-flow" class="calc-input" data-path="tails.targetFlowMlh" type="number" step="1" min="0" placeholder="Авто" inputmode="numeric"></div>
<div class="calc-field"><label for="calc-tails-strength">Крепость хвостов, % об.</label><input id="calc-tails-strength" class="calc-input" data-path="tails.strengthPct" type="number" step="0.5" min="1" max="100" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-tails-temp">Т завершения хвостов, °C</label><input id="calc-tails-temp" class="calc-input" data-path="ssvcSettings.tails_temp" type="number" step="0.1" min="0" placeholder="0 = по крепости" inputmode="decimal"></div>
</div>
<p class="calc-issue-slot" data-issue-for="tails.percent" aria-live="polite"></p>
<dl class="calc-fraction-results">
<div><dt>Объём</dt><dd data-result="analytics.fractions.tailsMl"></dd></div>
<div><dt>Скорость</dt><dd data-result="analytics.flows.tails"></dd></div>
<div><dt>Время</dt><dd data-result="analytics.timers.tails"></dd></div>
</dl>
<p class="calc-hint">Если задана температура завершения хвостов, она перекрывает крепость: модель берёт крепость из кривой кипения куба.</p>
</div>
<details class="calc-secondary">
<summary class="calc-secondary-title">Формула, гистерезис и предекремент — служебные поля SSVC</summary>
<p class="calc-section-goal">Обычно настраивается один раз на самом контроллере. Раскройте, если хотите проверить, когда начнётся снижение скорости.</p>
<div class="calc-fields">
<div class="calc-field"><label for="calc-formula">Режим снижения</label><select id="calc-formula" class="calc-input" data-path="ssvcSettings.formula"><option value="0">Выкл</option><option value="1">Формула</option><option value="2">Авто 92+</option></select></div>
<div class="calc-field"><label for="calc-formula-start">Начало формулы, °C</label><input id="calc-formula-start" class="calc-input" data-path="ssvcSettings.formula_start_temp" type="number" step="0.1" min="84" max="100" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-first-predec">Ожидаемая T первого предекремента, °C</label><input id="calc-first-predec" class="calc-input" data-path="planning.firstPredecTd2" type="number" step="0.1" min="92" max="99" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-hyst">Гистерезис, °C</label><input id="calc-hyst" class="calc-input" data-path="ssvcSettings.hyst" type="number" step="0.01" min="0" max="50" inputmode="decimal"></div>
<div class="calc-field"><label for="calc-predec">Предекремент</label><select id="calc-predec" class="calc-input" data-path="ssvcSettings.predec"><option value="0">Выкл</option><option value="7">0,07 °C</option><option value="13">0,13 °C</option></select></div>
</div>
<div id="calc-predec-warning" class="calc-inline-warning" role="status" aria-live="polite"></div>
<dl class="calc-fraction-results">
<div><dt>Формула</dt><dd><span data-result="analytics.formula.start"></span> → <span data-result="analytics.formula.end"></span></dd></div>
<div id="an-formula-drop"><dt>Снижение на предекременте</dt><dd data-result="analytics.formula.initialDropPct"></dd></div>
</dl>
<p class="calc-hint">Оценка: линейное снижение от начала формулы до 99 °C; в «Авто 92+» начало фиксировано на 92 °C. Для 0,07 °C нужен гистерезис ≥ 0,12 °C, для 0,13 °C — ≥ 0,18 °C.</p>
</details>
</section>
<section class="calc-section" id="step-4" aria-labelledby="step-4-title" hidden>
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
<footer class="calc-footer">
<button type="button" class="calc-btn" data-step-prev disabled>← Назад</button>
<button type="button" class="calc-btn calc-btn--ghost" id="reset-all-btn" title="Сбросить все настройки к значениям по умолчанию">Сбросить</button>
<span class="calc-step-progress" data-step-progress aria-live="polite">Шаг 1 из 4: Сырьё</span>
<button type="button" class="calc-btn calc-btn--primary" data-step-next>Далее →</button>
</footer>
</div>
<!-- CALCULATOR:END -->

## Обозначения

Подробный разбор принципов расчёта, примеры и различия между фракциями — на
странице [«Как калькулятор считает фракции»](model.md).

- **АС (абсолютный спирт)** — сколько чистого спирта в кубе. Доли фракций считаются
  от него, а не от объёма жидкости.
- **Открытие клапана** — сколько секунд из периода клапан открыт. Если для нужной
  скорости его не хватает или получается больше 99,9 с, программа сообщит об ошибке.
- **КПН** — коэффициент паровой нагрузки, насколько загружена колонна. Чем выше,
  тем больше пара проходит через насадку.
- **Полное испарение АС** — время, за которое при текущей мощности испарился бы весь
  спирт. По нему считается этап голов.

## Чего расчёт не учитывает

- вся введённая мощность считается идущей на испарение — КПД нагрева и теплопотери
  не учитываются;
- время нагрева куба в общее время не входит;
- стопы по ТД1 и повторные предекременты не моделируются, поэтому реальное время
  тела будет не меньше расчётного;
- давление принято нормальным (1 атм), разрежение в кубе на расчёт не влияет.

Числа показывают согласованность параметров, а не гарантию процесса.
