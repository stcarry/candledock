/* ═══════════════════════════════════════════════════
   Backtest App — main.js
   인터랙션: 사이드바, 티커 추가/삭제, 전략 탭,
             고급설정 토글, 벤치마크, 폼 제출
═══════════════════════════════════════════════════ */

// ────────────────────────────────────────
// 전역 상태
// ────────────────────────────────────────
window.lastPayload = null; // 포트폴리오 저장을 위해 마지막 실행 파라미터 보관

// ────────────────────────────────────────
// 다크모드
// ────────────────────────────────────────
function setTheme(mode) {
  if (mode === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
  localStorage.setItem('theme', mode);

  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.classList.toggle('active', btn.id === `theme-${mode}`);
  });
}

// 페이지 로드 시 저장된 테마 적용
(function () {
  const saved = localStorage.getItem('theme') || 'light';
  setTheme(saved);
})();


// ────────────────────────────────────────
// 사이드바 그룹 토글
// ────────────────────────────────────────
function toggleNavGroup(groupId) {
  const group = document.getElementById(groupId);
  if (!group) return;
  group.classList.toggle('open');
}

// 페이지 로드 시 active 그룹 자동 열기
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.nav-group').forEach(g => {
    if (g.querySelector('.nav-item.active')) g.classList.add('open');
  });
});


// ────────────────────────────────────────
// 전략 탭 전환 (거치식 / 적립식)
// ────────────────────────────────────────
let currentStrategy = 'buyhold';

function switchStrategy(type) {
  currentStrategy = type;

  // 탭 버튼 active
  document.querySelectorAll('.seg-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.type === type);
  });

  // 필드 전환
  const buyholdFields    = document.getElementById('fields-buyhold');
  const accumulateFields = document.getElementById('fields-accumulate');
  if (buyholdFields && accumulateFields) {
    buyholdFields.classList.toggle('hidden', type !== 'buyhold');
    accumulateFields.classList.toggle('hidden', type !== 'accumulate');
  }

  // 모드별 금액 컬럼 라벨 + 플레이스홀더 변경
  const labelText       = type === 'buyhold' ? tr('매입금액', 'Purchase amount') : tr('1회차 적립금액', 'First-round recurring amount');
  const placeholderText = type === 'buyhold' ? tr('예: 5,000,000', 'e.g. 5,000,000') : tr('예: 300,000', 'e.g. 300,000');
  const amountLabel = document.getElementById('amount-col-label');
  if (amountLabel) amountLabel.textContent = labelText;
  document.querySelectorAll('input[name="amounts[]"]').forEach(el => {
    el.placeholder = placeholderText;
  });

  // URL 파라미터 업데이트 (히스토리 오염 없이)
  const url = new URL(window.location);
  url.searchParams.set('type', type);
  window.history.replaceState({}, '', url);
}


// ────────────────────────────────────────
// 티커 추가 / 삭제
// ────────────────────────────────────────
let tickerCount = 1;

function addTicker() {
  const list = document.getElementById('ticker-list');
  if (!list) return;

  const idx = tickerCount++;
  const amountPlaceholder = currentStrategy === 'buyhold' ? tr('예: 5,000,000', 'e.g. 5,000,000') : tr('예: 300,000', 'e.g. 300,000');

  const row = document.createElement('div');
  row.className = 'ticker-row';
  row.dataset.index = idx;
  row.innerHTML = `
    <div class="form-group" style="flex:2; margin-bottom:0;">
      <input class="input" type="text" name="tickers[]"
             placeholder="${tr('예: TSLA, 035420', 'e.g. TSLA, 035420')}" autocomplete="off" data-index="${idx}" />
      <label style="font-size: 11px; display:flex; align-items:center; gap:4px; margin-top:6px; color:var(--c-text-muted);">
        <input type="checkbox" class="is-crypto-checkbox"> ${tr('코인 (Hyperliquid)', 'Crypto (Hyperliquid)')}
      </label>
    </div>
    <div class="form-group amount-input-wrap" style="flex:1; margin-bottom:0;">
      <input class="input num" type="number" name="amounts[]"
             placeholder="${amountPlaceholder}" min="0" step="1" data-index="${idx}" />
    </div>
    <button type="button" class="btn-icon remove-ticker" data-index="${idx}"
            onclick="removeTicker(${idx})" title="${tr('티커 삭제', 'Remove ticker')}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="10"/>
        <line x1="15" y1="9" x2="9" y2="15"/>
        <line x1="9" y1="9" x2="15" y2="15"/>
      </svg>
    </button>
  `;
  list.appendChild(row);

  updateTickerUI();
  row.querySelector('input[name="tickers[]"]').focus();
}

function removeTicker(idx) {
  const row = document.querySelector(`.ticker-row[data-index="${idx}"]`);
  if (row) row.remove();
  updateTickerUI();
}

function updateTickerUI() {
  const rows = document.querySelectorAll('.ticker-row');
  const hint = document.getElementById('multi-ticker-hint');

  rows.forEach(row => {
    const btn = row.querySelector('.remove-ticker');
    if (btn) btn.classList.toggle('hidden', rows.length <= 1);
  });

  if (hint) hint.style.display = rows.length > 1 ? 'block' : 'none';
}


// ────────────────────────────────────────
// 고급 설정 아코디언
// ────────────────────────────────────────
function toggleAdvanced() {
  const header = document.getElementById('advanced-header');
  const body   = document.getElementById('advanced-body');
  if (!header || !body) return;

  const isOpen = body.classList.toggle('open');
  header.classList.toggle('open', isOpen);
}


// ────────────────────────────────────────
// 벤치마크 셀렉트 토글
// ────────────────────────────────────────
function toggleBenchmarkSelect() {
  const chk    = document.getElementById('toggle-benchmark');
  const select = document.getElementById('benchmark-select');
  if (!select) return;
  select.classList.toggle('hidden', !chk.checked);
}

// 벤치마크 "직접 입력" 선택 시 텍스트 필드 표시
document.addEventListener('change', (e) => {
  if (e.target.name === 'benchmark_ticker') {
    const custom = document.getElementById('benchmark-custom');
    if (custom) custom.classList.toggle('hidden', e.target.value !== 'custom');
  }
});


// ────────────────────────────────────────
// 폼 제출
// ────────────────────────────────────────
const form = document.getElementById('backtest-form');
console.log('[DEBUG] form element:', form);  // null이면 form을 못 찾는 것

if (form) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    console.log('[DEBUG] form submit fired');

    const runBtn = document.getElementById('run-btn');
    setLoading(runBtn, true);

    // 결과 영역 초기화
    const resultSection = document.getElementById('result-section');
    if (resultSection) resultSection.classList.remove('visible');

    // FormData → payload 구성
    const formData = new FormData(form);
    const raw      = formDataToObject(formData);

    const rawTickers = [];
    const rawAmounts = [];
    document.querySelectorAll('#ticker-list .ticker-row').forEach(row => {
      const tInput = row.querySelector('input[name="tickers[]"]');
      const aInput = row.querySelector('input[name="amounts[]"]');
      const cCheck = row.querySelector('.is-crypto-checkbox');
      if (tInput && tInput.value.trim() !== '') {
        let t = tInput.value.trim();
        if (cCheck && cCheck.checked && !t.toUpperCase().startsWith('HL:')) {
          t = 'HL:' + t;
        }
        rawTickers.push(t);
        rawAmounts.push(aInput ? aInput.value : '');
      }
    });

    const payload = {
      strategy_type:      currentStrategy,
      tickers:            rawTickers,
      amounts:            rawAmounts.map(a => parseFloat(a) || 0),
      start_date:         raw['start_date']       || '',
      end_date:           raw['end_date']         || '',
      periodic_amount:    parseFloat(raw['periodic_amount']) || 0,
      seed_amount:        parseFloat(raw['seed_amount'])     || 0,
      frequency:          raw['frequency']        || '1W',
      fee_rate:           raw['fee_rate'] !== '' ? parseFloat(raw['fee_rate']) : null,
      price_basis:        raw['price_basis']      || 'open',
      reinvest_dividend:  !!raw['reinvest_dividend'],
      use_benchmark:      !!raw['use_benchmark'],
      benchmark_ticker:   raw['benchmark_ticker'] || '',
      benchmark_custom:   raw['benchmark_custom'] || '',
      currency:           raw['currency']         || 'auto',
    };

    // 빈 티커 + 대응 금액 함께 제거
    const filtered = payload.tickers
      .map((t, i) => ({ t: t.trim(), a: payload.amounts[i] ?? 0 }))
      .filter(({ t }) => t !== '');
    payload.tickers = filtered.map(({ t }) => t);
    payload.amounts = filtered.map(({ a }) => a);

    if (payload.tickers.length === 0) {
      alert(tr('티커를 입력해주세요', 'Please enter a ticker'));
      setLoading(runBtn, false);
      return;
    }

    if (payload.amounts.every(a => !a)) {
      const msg = currentStrategy === 'buyhold' ? tr('매입금액을 입력해주세요', 'Please enter a purchase amount') : tr('1회차 적립금액을 입력해주세요', 'Please enter the first-round recurring amount');
      alert(msg);
      setLoading(runBtn, false);
      return;
    }

    try {
      const res  = await fetch('/api/backtest/general', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(payload),
      });
      const data = await res.json();

      if (data.error) {
        showError(data.error);
      } else {
        window.lastPayload = payload; // 저장
        console.log('[DEBUG] window.lastPayload updated (General):', window.lastPayload);
        renderResult(data);

        // 안내 메시지(notices) 처리
        if (data.notices && data.notices.length > 0) {
          data.notices.forEach(msg => {
            const noticeDiv = document.createElement('div');
            noticeDiv.className = 'alert alert-info mt-4';
            noticeDiv.style.padding = 'var(--sp-3) var(--sp-4)';
            noticeDiv.style.fontSize = '13px';
            noticeDiv.style.borderRadius = 'var(--r-md)';
            noticeDiv.style.background = 'var(--c-primary-light)';
            noticeDiv.style.color = 'var(--c-primary)';
            noticeDiv.style.border = '1px solid var(--c-primary)';
            noticeDiv.innerHTML = `<strong>${tr('안내:', 'Note:')}</strong> ${msg}`;

            const metricsGrid = document.getElementById('metrics-grid');
            if (metricsGrid) {
              metricsGrid.parentNode.insertBefore(noticeDiv, metricsGrid);
            }
          });
        }

        // 결과 영역으로 스크롤
        resultSection && resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } catch (err) {
      console.error(err);
      showError(tr('서버와 통신 중 오류가 발생했습니다.', 'An error occurred while communicating with the server.'));
    } finally {
      setLoading(runBtn, false);
    }
  });
}

const compareForm = document.getElementById('compare-form');
let compareBlockSeq = 0;

function getSpecialStrategies() {
  const el = document.getElementById('special-strategies-data');
  if (!el) return [];
  try { return JSON.parse(el.textContent || '[]'); } catch { return []; }
}

const specialStrategies = getSpecialStrategies();

function initComparePage() {
  if (!compareForm) return;

  const addBtn = document.getElementById('add-compare-block-btn');
  if (addBtn) addBtn.addEventListener('click', () => addCompareBlock());

  addCompareBlock('buyhold');
  addCompareBlock('accumulate');

  compareForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const runBtn = document.getElementById('compare-run-btn');
    setLoading(runBtn, true);

    const resultSection = document.getElementById('compare-result-section');
    if (resultSection) resultSection.classList.remove('visible');

    try {
      const payload = collectComparePayload();
      const res = await fetch('/api/backtest/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.error) {
        showCompareError(data.error);
      } else {
        renderCompareResult(data);
        resultSection && resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } catch (err) {
      showCompareError(err.message || tr('비교 백테스트 요청을 구성할 수 없습니다.', 'Unable to build the comparison backtest request.'));
    } finally {
      setLoading(runBtn, false);
    }
  });
}

function addCompareBlock(defaultType = 'buyhold') {
  const container = document.getElementById('compare-blocks');
  if (!container) return;

  const blockId = compareBlockSeq++;
  const block = document.createElement('div');
  block.className = 'card compare-block';
  block.dataset.blockId = blockId;
  block.innerHTML = `
    <div class="compare-block-header">
      <div>
        <div class="compare-block-title">${tr('비교 대상', 'Comparison')} ${blockId + 1}</div>
        <div class="text-caption compare-block-summary">${tr('전략과 투자 대상을 입력하세요', 'Enter a strategy and the assets to invest in')}</div>
      </div>
      <button type="button" class="btn-icon" onclick="removeCompareBlock(${blockId})" title="${tr('비교 대상 삭제', 'Remove comparison')}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>
        </svg>
      </button>
    </div>

    <div class="form-row">
      <div class="form-group">
        <label class="form-label">${tr('전략 선택', 'Select strategy')}</label>
        <select class="select compare-strategy-select">
          <option value="buyhold">${tr('거치식 (Buy & Hold)', 'Lump-sum (Buy & Hold)')}</option>
          <option value="accumulate">${tr('적립식 (Accumulate)', 'Recurring (DCA)')}</option>
          ${specialStrategies.map(s => `<option value="special_${escapeHtml(s.id)}">${escapeHtml(s.title)}</option>`).join('')}
        </select>
      </div>
    </div>

    <div class="compare-dynamic-fields"></div>
  `;
  container.appendChild(block);

  const select = block.querySelector('.compare-strategy-select');
  select.value = defaultType;
  select.addEventListener('change', () => renderCompareBlockFields(block));
  renderCompareBlockFields(block);
}

function removeCompareBlock(blockId) {
  const blocks = document.querySelectorAll('.compare-block');
  if (blocks.length <= 2) {
    alert(tr('비교 대상은 최소 2개가 필요합니다.', 'At least 2 comparison items are required.'));
    return;
  }
  const block = document.querySelector(`.compare-block[data-block-id="${blockId}"]`);
  if (block) block.remove();
}

function renderCompareBlockFields(block) {
  const type = block.querySelector('.compare-strategy-select').value;
  const wrap = block.querySelector('.compare-dynamic-fields');
  const isAccumulate = type === 'accumulate';
  const isSpecial = type.startsWith('special_');
  const special = isSpecial ? specialStrategies.find(s => `special_${s.id}` === type) : null;
  const amountLabel = isAccumulate ? tr('1회차 적립금액', 'First-round recurring amount') : tr('매입금액', 'Purchase amount');
  const amountPlaceholder = isAccumulate ? tr('예: 300000', 'e.g. 300000') : tr('예: 5000000', 'e.g. 5000000');

  wrap.innerHTML = `
    <div class="form-section">
      <div class="ticker-header">
        <div class="form-label" style="flex:2; margin-bottom:0;">${tr('주식 티커', 'Stock ticker')}</div>
        ${isSpecial ? '' : `<div class="form-label" style="flex:1; margin-bottom:0;">${amountLabel}</div>`}
        <div style="width:32px; flex-shrink:0;"></div>
      </div>
      <div class="ticker-list compare-ticker-list">
        ${renderCompareTickerRow(block.dataset.blockId, 0, amountPlaceholder, isSpecial)}
      </div>
      <button type="button" class="btn btn-ghost btn-sm mt-2" onclick="addCompareTicker(${block.dataset.blockId})">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
        </svg>
        ${tr('티커 추가', 'Add ticker')}${isSpecial ? tr(' (같은 파라미터로 포트폴리오)', ' (portfolio with the same parameters)') : tr(' (포트폴리오)', ' (portfolio)')}
      </button>
    </div>
    ${isAccumulate ? renderAccumulateFields() : ''}
    ${isSpecial && special ? renderSpecialParamFields(special.params || []) : renderGeneralAdvancedFields()}
  `;

  applyCompareModeDefaults(block);
  updateCompareTickerUI(block);
}

function renderCompareTickerRow(blockId, rowId, amountPlaceholder, isSpecial) {
  return `
    <div class="ticker-row compare-ticker-row" data-row-id="${rowId}">
      <div class="form-group" style="flex:2; margin-bottom:0;">
        <input class="input compare-ticker" type="text" placeholder="${tr('예: AAPL, TQQQ, 005930', 'e.g. AAPL, TQQQ, 005930')}" autocomplete="off" required />
      </div>
      ${isSpecial ? '' : `
      <div class="form-group" style="flex:1; margin-bottom:0;">
        <input class="input num compare-amount" type="number" placeholder="${amountPlaceholder}" min="0" step="1" required />
      </div>`}
      <button type="button" class="btn-icon compare-remove-ticker" onclick="removeCompareTicker(${blockId}, ${rowId})" title="${tr('티커 삭제', 'Remove ticker')}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>
        </svg>
      </button>
    </div>
  `;
}

function addCompareTicker(blockId) {
  const block = document.querySelector(`.compare-block[data-block-id="${blockId}"]`);
  if (!block) return;
  const type = block.querySelector('.compare-strategy-select').value;
  const isSpecial = type.startsWith('special_');
  const amountPlaceholder = type === 'accumulate' ? tr('예: 300000', 'e.g. 300000') : tr('예: 5000000', 'e.g. 5000000');
  const list = block.querySelector('.compare-ticker-list');
  const rowId = Date.now();
  list.insertAdjacentHTML('beforeend', renderCompareTickerRow(blockId, rowId, amountPlaceholder, isSpecial));
  updateCompareTickerUI(block);
  list.querySelector(`.compare-ticker-row[data-row-id="${rowId}"] .compare-ticker`).focus();
}

function removeCompareTicker(blockId, rowId) {
  const block = document.querySelector(`.compare-block[data-block-id="${blockId}"]`);
  if (!block) return;
  const row = block.querySelector(`.compare-ticker-row[data-row-id="${rowId}"]`);
  if (row) row.remove();
  updateCompareTickerUI(block);
}

function updateCompareTickerUI(block) {
  const rows = block.querySelectorAll('.compare-ticker-row');
  rows.forEach(row => {
    const btn = row.querySelector('.compare-remove-ticker');
    if (btn) btn.classList.toggle('hidden', rows.length <= 1);
  });
}

function renderAccumulateFields() {
  return `
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">${tr('초기 시드 (선택)', 'Initial seed (optional)')}</label>
        <input class="input num compare-seed-amount" type="number" placeholder="${tr('초기 거치 금액 — 없으면 0', 'Initial lump-sum amount — 0 if none')}" min="0" step="1" />
      </div>
      <div class="form-group">
        <label class="form-label">${tr('매수 주기', 'Buy interval')}</label>
        <select class="select compare-frequency">
          <option value="1D">${tr('매일', 'Daily')}</option>
          <option value="1W" selected>${tr('1주 1회', 'Once a week')}</option>
          <option value="2W">${tr('2주 1회', 'Every 2 weeks')}</option>
          <option value="4W">${tr('4주 1회 (월 1회)', 'Every 4 weeks (monthly)')}</option>
        </select>
      </div>
    </div>
  `;
}

function renderGeneralAdvancedFields() {
  return `
    <div class="compare-advanced-grid">
      <div class="form-group">
        <label class="form-label">${tr('거래 수수료율 (%)', 'Trading fee rate (%)')}</label>
        <input class="input num compare-fee-rate" type="number" placeholder="${tr('자동', 'Auto')}" step="0.001" min="0" max="5" />
      </div>
      <div class="form-group">
        <label class="form-label">${tr('매수 가격 기준', 'Buy price basis')}</label>
        <select class="select compare-price-basis">
          <option value="open" selected>${tr('당일 시가', 'Same-day open')}</option>
          <option value="close">${tr('당일 종가', 'Same-day close')}</option>
          <option value="prev_close">${tr('전일 종가', 'Previous close')}</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">${tr('통화 표시', 'Currency display')}</label>
        <select class="select compare-currency">
          <option value="auto" selected>${tr('자동', 'Auto')}</option>
          <option value="KRW">${tr('KRW (원)', 'KRW (won)')}</option>
          <option value="USD">${tr('USD (달러)', 'USD (dollars)')}</option>
        </select>
      </div>
      <div class="toggle-wrap compare-toggle-row">
        <div>
          <div class="toggle-label">${tr('배당금 재투자', 'Reinvest dividends')}</div>
          <span class="toggle-label-sub">${tr('배당금을 즉시 재매수합니다', 'Dividends are reinvested immediately')}</span>
        </div>
        <label class="toggle">
          <input type="checkbox" class="compare-reinvest-dividend" />
          <div class="toggle-track"></div>
        </label>
      </div>
    </div>
  `;
}

function renderSpecialParamFields(params) {
  if (!params.length) return '';
  const selects = params.filter(p => p.type === 'select');
  const inputs = params.filter(p => p.type !== 'select');
  return `
    <div class="compare-special-fields">
      ${selects.map(renderSpecialSelectField).join('')}
      ${inputs.length ? `<div class="compare-advanced-grid">${inputs.map(renderSpecialInputField).join('')}</div>` : ''}
    </div>
  `;
}

function renderSpecialSelectField(param) {
  const defaults = param.mode_defaults ? ` data-mode-defaults='${escapeHtml(JSON.stringify(param.mode_defaults))}'` : '';
  return `
    <div class="form-group mb-4">
      <label class="form-label">${escapeHtml(param.label || param.name)}</label>
      <select class="select compare-special-param" data-param-name="${escapeHtml(param.name)}"${defaults} ${param.required ? 'required' : ''}>
        ${(param.options || []).map(opt => `<option value="${escapeHtml(opt.value)}" ${opt.value === param.default ? 'selected' : ''}>${escapeHtml(opt.label || opt.value)}</option>`).join('')}
      </select>
      ${param.hint ? `<div class="text-caption mt-2">${escapeHtml(param.hint)}</div>` : ''}
    </div>
  `;
}

function renderSpecialInputField(param) {
  const type = param.type || 'text';
  return `
    <div class="form-group">
      <label class="form-label">${escapeHtml(param.label || param.name)}</label>
      <input class="input ${type === 'number' ? 'num' : ''} compare-special-param" type="${escapeHtml(type)}"
             data-param-name="${escapeHtml(param.name)}"
             value="${escapeHtml(param.default ?? '')}"
             placeholder="${escapeHtml(param.default ?? '')}"
             ${param.min !== undefined ? `min="${escapeHtml(param.min)}"` : ''}
             ${param.max !== undefined ? `max="${escapeHtml(param.max)}"` : ''}
             ${param.step !== undefined ? `step="${escapeHtml(param.step)}"` : type === 'number' ? 'step="1"' : ''}
             ${param.required ? 'required' : ''} />
      ${param.hint ? `<div class="text-caption mt-2">${escapeHtml(param.hint)}</div>` : ''}
    </div>
  `;
}

function applyCompareModeDefaults(block) {
  block.querySelectorAll('select[data-mode-defaults]').forEach(selectEl => {
    const apply = () => {
      let defaults;
      try { defaults = JSON.parse(selectEl.dataset.modeDefaults); } catch { return; }
      const modeVals = defaults[selectEl.value];
      if (!modeVals) return;
      for (const [fieldName, fieldVal] of Object.entries(modeVals)) {
        const input = block.querySelector(`.compare-special-param[data-param-name="${fieldName}"]`);
        if (input) input.value = fieldVal;
      }
    };
    apply();
    selectEl.addEventListener('change', apply);
  });
}

function collectComparePayload() {
  const startDate = compareForm.querySelector('[name="start_date"]').value;
  const endDate = compareForm.querySelector('[name="end_date"]').value;
  const items = [...document.querySelectorAll('.compare-block')].map((block, idx) => {
    const strategyType = block.querySelector('.compare-strategy-select').value;
    const tickers = [...block.querySelectorAll('.compare-ticker')].map(input => input.value.trim()).filter(Boolean);
    if (!tickers.length) throw new Error(tr(`${idx + 1}번째 비교 대상의 티커를 입력해주세요.`, `Please enter a ticker for comparison item #${idx + 1}.`));

    const item = { strategy_type: strategyType, tickers };
    if (strategyType.startsWith('special_')) {
      const params = {};
      block.querySelectorAll('.compare-special-param').forEach(input => {
        const name = input.dataset.paramName;
        const value = input.value;
        params[name] = input.type === 'number' && value !== '' ? Number(value) : value;
      });
      item.params = params;
    } else {
      const amounts = [...block.querySelectorAll('.compare-amount')].map(input => Number(input.value) || 0);
      if (amounts.every(v => v <= 0)) throw new Error(tr(`${idx + 1}번째 비교 대상의 금액을 입력해주세요.`, `Please enter an amount for comparison item #${idx + 1}.`));
      item.amounts = amounts;
      item.fee_rate = block.querySelector('.compare-fee-rate')?.value !== '' ? Number(block.querySelector('.compare-fee-rate').value) : null;
      item.price_basis = block.querySelector('.compare-price-basis')?.value || 'open';
      item.currency = block.querySelector('.compare-currency')?.value || 'auto';
      item.reinvest_dividend = !!block.querySelector('.compare-reinvest-dividend')?.checked;
      if (strategyType === 'accumulate') {
        item.seed_amount = Number(block.querySelector('.compare-seed-amount')?.value) || 0;
        item.frequency = block.querySelector('.compare-frequency')?.value || '1W';
      }
    }
    return item;
  });

  if (items.length < 2) throw new Error(tr('비교 대상은 2개 이상 추가해주세요.', 'Please add at least 2 comparison items.'));
  return { start_date: startDate, end_date: endDate, items };
}

function renderCompareResult(data) {
  const section = document.getElementById('compare-result-section');
  if (section) section.classList.add('visible');

  if (data.chart_b64) {
    const chartBody = document.getElementById('chart-body');
    chartBody.innerHTML = `<img src="data:image/png;base64,${data.chart_b64}" alt="${tr('전략 비교 차트', 'Strategy comparison chart')}" style="width:100%; height:auto; display:block;" />`;
  }
  if (data.table_rows) renderTable(data.table_rows, data.table_headers);

  // 일별 상세 데이터 테이블 렌더링
  renderDailyTable(data, true);

  const title = document.getElementById('compare-chart-title');
  if (title && data.title) title.textContent = data.title;

  const notices = document.getElementById('compare-notices');
  if (notices) {
    notices.innerHTML = (data.notices || []).map(msg => `<div class="alert alert-info mb-4"><strong>${tr('안내:', 'Note:')}</strong> ${escapeHtml(msg)}</div>`).join('');
  }

  window._lastResult = data;
  window._currency = data.currency || 'USD';
}

function showCompareError(msg) {
  const section = document.getElementById('compare-result-section');
  if (section) section.classList.add('visible');
  const chartBody = document.getElementById('chart-body');
  if (chartBody) {
    chartBody.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="var(--c-error)" stroke-width="1.5" width="40" height="40">
          <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
        <div class="empty-state-title" style="color:var(--c-error)">${tr('오류가 발생했습니다', 'An error occurred')}</div>
        <div class="empty-state-desc">${escapeHtml(msg)}</div>
      </div>`;
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

initComparePage();


let lastPayload = null; // 포트폴리오 저장을 위해 마지막 실행 파라미터 보관

// ────────────────────────────────────────
// 결과 렌더링
// ────────────────────────────────────────
function renderResult(data) {
  const section = document.getElementById('result-section');
  if (!section) return;
  section.classList.add('visible');

  // 지표 카드
  if (data.metrics) renderMetrics(data.metrics, data.currency);

  // 차트 이미지
  if (data.chart_b64) {
    const chartBody = document.getElementById('chart-body');
    chartBody.innerHTML = `<img src="data:image/png;base64,${data.chart_b64}"
      alt="${tr('백테스트 결과 차트', 'Backtest result chart')}" style="width:100%; height:auto; display:block;" />`;
  }

  // 성과 요약 테이블
  if (data.table_rows) renderTable(data.table_rows, data.table_headers);

  // 일별 상세 데이터 테이블
  renderDailyTable(data, false);

  // 기간 배지
  const badge = document.getElementById('result-period-badge');
  if (badge && data.period) badge.textContent = data.period;

  // 차트 섹션 타이틀
  const title = document.getElementById('chart-title');
  if (title && data.title) title.textContent = data.title;

  // 저장 버튼 표시 (포트폴리오 관리 페이지가 아닐 때만)
  const saveBtn = document.getElementById('btn-save-portfolio');
  if (saveBtn) {
    console.log('[DEBUG] Showing save button');
    saveBtn.style.setProperty('display', 'inline-flex', 'important');
  } else {
    console.warn('[DEBUG] Save button not found in DOM');
  }

  // 복수 티커면 all_metrics 테이블도 표시
  window._lastResult = data;
  window._currency   = data.currency || 'USD';
}

async function savePortfolio(event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  console.log('[DEBUG] savePortfolio clicked. window.lastPayload:', window.lastPayload);

  if (!window.lastPayload) {
    alert(tr('저장할 백테스트 결과가 없습니다. 백테스트를 먼저 실행해주세요.', 'There is no backtest result to save. Please run a backtest first.'));
    return;
  }

  const defaultName = tr(`나의 포트폴리오 ${new Date().toLocaleString()}`, `My portfolio ${new Date().toLocaleString()}`);

  // 커스텀 모달 열기
  const modal = document.getElementById('modal-container');
  const input = document.getElementById('modal-input');
  const confirmBtn = document.getElementById('modal-confirm-btn');

  if (!modal || !input || !confirmBtn) {
    console.error('[DEBUG] Modal elements not found');
    return;
  }

  input.value = defaultName;
  modal.classList.add('visible');
  input.focus();
  input.select();

  // 이전 이벤트 리스너 제거 (중복 방지)
  const newBtn = confirmBtn.cloneNode(true);
  confirmBtn.parentNode.replaceChild(newBtn, confirmBtn);

  newBtn.addEventListener('click', async () => {
    const name = input.value.trim();
    if (!name) {
      alert(tr('이름을 입력해주세요.', 'Please enter a name.'));
      return;
    }

    try {
      setLoading(newBtn, true);
      console.log('[DEBUG] Attempting to save portfolio via modal:', name);
      const res = await fetch('/api/portfolios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name,
          payload: window.lastPayload
        })
      });

      const data = await res.json();
      if (data.ok) {
        alert(tr('성공: 포트폴리오가 저장되었습니다!', 'Success: the portfolio has been saved!'));
        closeModal();
        if (window.location.pathname.endsWith('/portfolios.html')) {
          location.reload();
        }
      } else {
        alert(tr('실패: ', 'Failed: ') + (data.error || tr('알 수 없는 오류', 'Unknown error')));
      }
    } catch (err) {
      console.error('[DEBUG] Save error:', err);
      alert(tr('오류: 서버와 통신할 수 없습니다.\n', 'Error: unable to communicate with the server.\n') + err.message);
    } finally {
      setLoading(newBtn, false);
    }
  });
}

function closeModal() {
  const modal = document.getElementById('modal-container');
  if (modal) modal.classList.remove('visible');
}

/**
 * 범용 컨펌 모달 띄우기
 * @param {string} title - 제목
 * @param {string} message - 메시지
 * @param {string} btnText - 버튼 텍스트
 * @param {function} onConfirm - 확인 시 실행할 콜백
 */
function showConfirmModal(title, message, btnText, onConfirm) {
  const modal = document.getElementById('confirm-modal-container');
  const titleEl = document.getElementById('confirm-modal-title');
  const msgEl = document.getElementById('confirm-modal-message');
  const btn = document.getElementById('confirm-modal-btn');

  if (!modal || !titleEl || !msgEl || !btn) return;

  titleEl.textContent = title;
  msgEl.textContent = message;
  btn.textContent = btnText;

  modal.classList.add('visible');

  // 이전 리스너 제거
  const newBtn = btn.cloneNode(true);
  btn.parentNode.replaceChild(newBtn, btn);

  newBtn.onclick = async () => {
    await onConfirm();
    closeConfirmModal();
  };
}

function closeConfirmModal() {
  const modal = document.getElementById('confirm-modal-container');
  if (modal) modal.classList.remove('visible');
}

function showError(msg) {
  const section = document.getElementById('result-section');
  if (section) section.classList.add('visible');

  const chartBody = document.getElementById('chart-body');
  if (chartBody) {
    chartBody.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="var(--c-error)" stroke-width="1.5" width="40" height="40">
          <circle cx="12" cy="12" r="10"/>
          <line x1="12" y1="8" x2="12" y2="12"/>
          <line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
        <div class="empty-state-title" style="color:var(--c-error)">${tr('오류가 발생했습니다', 'An error occurred')}</div>
        <div class="empty-state-desc">${msg}</div>
      </div>`;
  }
}

function renderMetrics(metrics, currency) {
  const grid = document.getElementById('metrics-grid');
  if (!grid) return;

  const cur = currency || metrics.currency || 'USD';
  const items = [
    { label: tr('테스트 기간', 'Test period'),  key: 'period',       cls: '',         size: 'span2' },
    { label: tr('총 투입 원금', 'Total principal invested'), key: 'total_invest',  cls: '',         size: '' },
    { label: tr('최종 자산', 'Final value'),    key: 'final_value',   cls: '',         size: '' },
    { label: tr('총 수익률', 'Total return'),    key: 'total_return',  cls: 'signed',   size: '' },
    { label: 'CAGR',        key: 'cagr',          cls: 'signed',   size: '' },
    { label: 'MDD',         key: 'mdd',           cls: 'negative', size: '' },
  ];

  grid.innerHTML = items.map(item => {
    const raw = metrics[item.key] ?? '—';
    let cls = '';
    if (item.cls === 'signed')   cls = typeof raw === 'number' ? (raw >= 0 ? 'positive' : 'negative') : '';
    if (item.cls === 'negative') cls = 'negative';

    return `
      <div class="metric-card ${item.size === 'span2' ? 'style="grid-column:span 2"' : ''}">
        <div class="metric-label">${item.label}</div>
        <div class="metric-value ${cls}">${formatMetric(raw, item.key, cur)}</div>
      </div>`;
  }).join('');
}

function renderTable(rows, headers) {
  const wrap = document.getElementById('result-table-wrap');
  if (!wrap || !rows?.length) return;

  const thead = headers.map(h => `<th>${h}</th>`).join('');
  const tbody = rows.map(row =>
    `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`
  ).join('');

  wrap.innerHTML = `
    <table class="data-table">
      <thead><tr>${thead}</tr></thead>
      <tbody>${tbody}</tbody>
    </table>
  `;
}


// ────────────────────────────────────────
// 일별 시계열 상세 데이터 렌더링
// ────────────────────────────────────────
const DAILY_COLUMN_LABELS = {
  date: tr('날짜', 'Date'),
  close: tr('종가', 'Close'),
  v: tr('V (목표가치)', 'V (Target value)'),
  min_band: tr('하단밴드', 'Lower band'),
  max_band: tr('상단밴드', 'Upper band'),
  qty: tr('보유수량', 'Shares held'),
  shares: tr('보유수량', 'Shares held'),
  avg_price: tr('평단가', 'Avg cost'),
  day_count: tr('진행회차', 'Round'),
  stock_eval: tr('주식평가금', 'Stock market value'),
  cash: tr('예수금', 'Cash'),
  pool: tr('Pool (예수금)', 'Pool (Cash)'),
  total_equity: tr('총자산', 'Total equity'),
  invested: tr('누적투입원금', 'Cumulative principal invested'),
  cagr: tr('시점별 CAGR', 'CAGR (point in time)'),
  mdd: tr('시점별 MDD', 'MDD (point in time)'),
  buy_qty: tr('당일매수(주)', 'Shares bought (day)'),
  sell_qty: tr('당일매도(주)', 'Shares sold (day)'),
  action: tr('매매동작', 'Trade action'),
  cycle_no: tr('사이클', 'Cycle'),
};

window._activeDailyTickerIndex = 0;
window._dailySortOrder = 'desc'; // 'desc' (최신순) | 'asc' (과거순)

function renderDailyTable(data, isCompare = false) {
  const wrap = document.getElementById('daily-table-wrap');
  if (!wrap) return;

  window._currentBacktestData = data;
  window._isCompareMode = isCompare;

  // 대상 데이터 추출
  let resultList = [];
  if (isCompare) {
    resultList = [{
      ticker: 'Compare',
      name: tr('전략 비교 전체', 'All compared strategies'),
      daily_data: data.daily_data || []
    }];
  } else if (data.results && data.results.length > 0) {
    resultList = data.results.filter(r => r.daily_data && r.daily_data.length > 0);
  } else if (data.daily_data) {
    resultList = [{
      ticker: data.title || tr('종목', 'Ticker'),
      name: data.title || '',
      daily_data: data.daily_data
    }];
  }

  if (!resultList.length || !resultList[0].daily_data || !resultList[0].daily_data.length) {
    wrap.innerHTML = `<div class="text-caption p-4 text-center">${tr('일별 시계열 데이터가 없습니다.', 'No daily time-series data.')}</div>`;
    return;
  }

  if (window._activeDailyTickerIndex >= resultList.length) {
    window._activeDailyTickerIndex = 0;
  }

  const activeResult = resultList[window._activeDailyTickerIndex];
  let rawRows = activeResult.daily_data || [];

  // 정렬 적용
  let rows = [...rawRows];
  if (window._dailySortOrder === 'desc') {
    rows.reverse();
  }

  const cur = data.currency || window._currency || 'USD';

  // 컬럼 키 추출 (첫 행 기준)
  const sampleRow = rows[0] || {};
  const keys = Object.keys(sampleRow);

  // 탭 생성 (다중 종목인 경우)
  let tabsHtml = '';
  if (resultList.length > 1) {
    tabsHtml = `
      <div class="tab-btn-group">
        ${resultList.map((r, idx) => `
          <button type="button" class="tab-pill ${idx === window._activeDailyTickerIndex ? 'active' : ''}" onclick="switchDailyTicker(${idx})">
            ${escapeHtml(r.name ? `${r.name} (${r.ticker})` : r.ticker)}
          </button>
        `).join('')}
      </div>
    `;
  }

  // 상단 툴바 (총 건수 및 정렬 토글)
  const toolbarHtml = `
    <div class="table-toolbar">
      <span class="table-meta-text">
        ${tr('총', 'Total')} <strong>${rawRows.length.toLocaleString()}</strong> ${tr('거래일 데이터', 'trading days of data')}
      </span>
      <div style="display:flex; align-items:center; gap:var(--sp-2);">
        <button type="button" class="btn btn-ghost btn-sm" onclick="toggleDailySort()">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M3 6h18M7 12h10M10 18h4"/>
          </svg>
          ${window._dailySortOrder === 'desc' ? tr('최신순 정렬', 'Newest first') : tr('과거순 정렬', 'Oldest first')}
        </button>
      </div>
    </div>
  `;

  // 테이블 헤더
  const theadHtml = keys.map(k => {
    const label = DAILY_COLUMN_LABELS[k] || k;
    return `<th>${escapeHtml(label)}</th>`;
  }).join('');

  // 테이블 바디
  const tbodyHtml = rows.map(row => {
    const cells = keys.map(k => {
      const val = row[k];
      return formatDailyCell(k, val, cur);
    }).join('');
    return `<tr>${cells}</tr>`;
  }).join('');

  wrap.innerHTML = `
    ${tabsHtml}
    ${toolbarHtml}
    <div class="daily-table-container">
      <table class="data-table">
        <thead><tr>${theadHtml}</tr></thead>
        <tbody>${tbodyHtml}</tbody>
      </table>
    </div>
  `;
}

function switchDailyTicker(idx) {
  window._activeDailyTickerIndex = idx;
  if (window._currentBacktestData) {
    renderDailyTable(window._currentBacktestData, window._isCompareMode);
  }
}

function toggleDailySort() {
  window._dailySortOrder = window._dailySortOrder === 'desc' ? 'asc' : 'desc';
  if (window._currentBacktestData) {
    renderDailyTable(window._currentBacktestData, window._isCompareMode);
  }
}

function formatDailyCell(key, val, currency) {
  if (val === null || val === undefined || val === '') return '<td>—</td>';

  // 날짜
  if (key === 'date') {
    return `<td style="font-weight:600;">${escapeHtml(val)}</td>`;
  }

  // 매매동작 / 텍스트
  if (key === 'action') {
    // 한국어/영어 라벨 모두 매칭 (서버 라벨은 언어별로 다르지만 핵심 키워드는 고정)
    const actionText = String(val);
    const actionLower = actionText.toLowerCase();
    let style = '';
    if (actionText.includes('익절') || /take[ -]profit|cycle ended/.test(actionLower)) style = 'color:var(--c-success); font-weight:600;';
    else if (actionText.includes('청산') || actionText.includes('손절') || /liquidation|stop[ -]loss/.test(actionLower)) style = 'color:var(--c-error); font-weight:600;';
    else if (actionText.includes('매수') || actionLower.includes('buy')) style = 'color:var(--c-primary); font-weight:600;';
    return `<td style="${style}">${escapeHtml(val)}</td>`;
  }

  // 수량
  if (['qty', 'shares', 'buy_qty', 'sell_qty', 'day_count'].includes(key)) {
    if (typeof val === 'number') {
      let cls = '';
      if (key === 'buy_qty' && val > 0) cls = 'style="color:var(--c-primary); font-weight:600;"';
      if (key === 'sell_qty' && val > 0) cls = 'style="color:var(--c-error); font-weight:600;"';
      const formatted = Number.isInteger(val) ? val.toLocaleString() : val.toFixed(4);
      return `<td ${cls}>${formatted}</td>`;
    }
    return `<td>${escapeHtml(val)}</td>`;
  }

  // 시점별 CAGR 및 MDD (%)
  if (['cagr', 'mdd'].includes(key) && typeof val === 'number') {
    const prefix = (key === 'cagr' && val > 0) ? '+' : '';
    let cls = '';
    if (key === 'cagr') cls = val >= 0 ? 'color:var(--c-success); font-weight:600;' : 'color:var(--c-error); font-weight:600;';
    if (key === 'mdd') cls = val < 0 ? 'color:var(--c-error); font-weight:600;' : '';
    return `<td style="${cls}">${prefix}${val.toFixed(2)}%</td>`;
  }

  // 금액 / 가격 필드
  if (typeof val === 'number') {
    const isKrw = currency === 'KRW';
    let formatted = '';
    if (['close', 'v', 'min_band', 'max_band', 'avg_price'].includes(key)) {
      formatted = isKrw ? `${Math.round(val).toLocaleString()}${tr('원', ' KRW')}` : `$${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    } else {
      formatted = isKrw ? `${Math.round(val).toLocaleString()}${tr('원', ' KRW')}` : `$${Math.round(val).toLocaleString()}`;
    }
    return `<td>${formatted}</td>`;
  }

  return `<td>${escapeHtml(val)}</td>`;
}


// ────────────────────────────────────────
// 다운로드
// ────────────────────────────────────────
function downloadChart() {
  const img = document.querySelector('#chart-body img');
  if (!img) return alert(tr('차트 이미지가 없습니다', 'There is no chart image'));

  const a = document.createElement('a');
  a.href     = img.src;
  a.download = `backtest_chart_${dateStr()}.png`;
  a.click();
}

function downloadCSV() {
  const table = document.querySelector('.card .table-wrap .data-table') || document.querySelector('.data-table');
  if (!table) return alert(tr('다운로드할 요약 데이터가 없습니다', 'There is no summary data to download'));

  const rows = [...table.querySelectorAll('tr')].map(r =>
    [...r.querySelectorAll('th, td')].map(c => `"${c.textContent.trim().replace(/"/g, '""')}"`).join(',')
  );
  // UTF-8 BOM (\uFEFF) 추가하여 엑셀 한글 깨짐 방지
  const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `backtest_summary_${dateStr()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadDailyCSV() {
  const data = window._currentBacktestData || window._lastResult;
  if (!data) return alert(tr('백테스트를 먼저 실행해주세요.', 'Please run a backtest first.'));

  let resultList = [];
  if (window._isCompareMode) {
    resultList = [{
      ticker: 'Compare',
      name: tr('전략비교', 'Strategy comparison'),
      daily_data: data.daily_data || []
    }];
  } else if (data.results && data.results.length > 0) {
    resultList = data.results.filter(r => r.daily_data && r.daily_data.length > 0);
  } else if (data.daily_data) {
    resultList = [{
      ticker: data.title || 'Backtest',
      name: data.title || '',
      daily_data: data.daily_data
    }];
  }

  if (!resultList.length || !resultList[0].daily_data || !resultList[0].daily_data.length) {
    return alert(tr('다운로드할 일별 시계열 데이터가 없습니다. 백테스트를 먼저 실행해주세요.', 'There is no daily time-series data to download. Please run a backtest first.'));
  }

  const activeResult = resultList[window._activeDailyTickerIndex || 0] || resultList[0];
  const rows = activeResult.daily_data || [];
  if (!rows.length) return alert(tr('일별 데이터가 비어 있습니다.', 'The daily data is empty.'));

  const keys = Object.keys(rows[0]);
  const headers = keys.map(k => DAILY_COLUMN_LABELS[k] || k);

  const csvRows = [headers.map(h => `"${h}"`).join(',')];
  rows.forEach(row => {
    const rowValues = keys.map(k => {
      const val = row[k];
      if (val === null || val === undefined) return '""';
      return `"${String(val).replace(/"/g, '""')}"`;
    });
    csvRows.push(rowValues.join(','));
  });

  const tickerName = (activeResult.ticker || 'data').replace(/[^a-zA-Z0-9가-힣_]/g, '_');
  const blob = new Blob(['\uFEFF' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `backtest_daily_${tickerName}_${dateStr()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}


// ────────────────────────────────────────
// 유틸
// ────────────────────────────────────────
function setLoading(btn, loading) {
  if (!btn) return;
  btn.disabled = loading;
  if (loading) {
    btn.dataset.origText = btn.innerHTML;
    btn.innerHTML = `
      <span style="display:inline-flex; align-items:center; gap:8px;">
        <span class="spinner" style="width:16px; height:16px; border-color: rgba(255,255,255,0.3); border-top-color:#fff;"></span>
        ${tr('분석 중...', 'Analyzing...')}
      </span>`;
  } else {
    btn.innerHTML = btn.dataset.origText || btn.innerHTML;
  }
}

function formDataToObject(formData) {
  const obj = {};
  formData.forEach((v, k) => {
    if (k.endsWith('[]')) {
      const key = k.slice(0, -2);
      obj[key] = obj[key] ? [...obj[key], v] : [v];
    } else {
      obj[k] = v;
    }
  });
  return obj;
}

function formatMetric(val, key, currency) {
  if (val === null || val === undefined || val === '—') return '—';
  const cur = currency || window._currency || 'USD';
  if (['total_return', 'cagr', 'mdd'].includes(key) && typeof val === 'number') {
    const prefix = val >= 0 ? '+' : '';
    return `${prefix}${val.toFixed(2)}%`;
  }
  if (['total_invest', 'final_value'].includes(key) && typeof val === 'number') {
    const v = Math.round(val).toLocaleString();
    return cur === 'KRW' ? `${v}${tr('원', ' KRW')}` : `$${v}`;
  }
  return String(val);
}

function dateStr() {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '');
}
