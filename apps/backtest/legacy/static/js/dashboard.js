/**
 * 전략 대시보드 - Chart.js 기반 실시간 현황 시각화
 */

let dashboardData = { vr: {}, infinite: {} };
let activeStrategy = 'vr';
let activeTicker = 'TQQQ';
let lastParsed = null;

// Chart instances
let mainChart = null;
let subChart1 = null;
let subChart2 = null;

// ─── Chart.js 글로벌 기본값 ───
Chart.defaults.font.family = "'Pretendard', 'SF Pro Display', -apple-system, sans-serif";
Chart.defaults.color = '#94a3b8';
Chart.defaults.borderColor = 'rgba(148,163,184,0.1)';

// ─── 초기화 ───
document.addEventListener('DOMContentLoaded', async () => {
  // 오늘 날짜 기본값
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById('input-date').value = today;

  await loadData();
  renderAll();
});


// ─── 데이터 로드 ───
async function loadData() {
  try {
    const res = await fetch('/api/dashboard/data');
    dashboardData = await res.json();
  } catch (e) {
    console.error('데이터 로드 실패:', e);
  }
}


// ─── 전략 탭 전환 ───
function switchStrategy(strategy, ticker) {
  activeStrategy = strategy;
  activeTicker = ticker;

  document.querySelectorAll('.dashboard-tabs .tab-btn').forEach(btn => {
    btn.classList.toggle('active',
      btn.dataset.strategy === strategy && btn.dataset.ticker === ticker);
  });

  renderAll();
}


function renderAll() {
  const records = getActiveRecords();
  renderCards(records);
  renderCharts(records);
  renderTable(records);
}


function getActiveRecords() {
  const strategyData = dashboardData[activeStrategy] || {};
  return strategyData[activeTicker] || [];
}


// ─── 현황 카드 렌더링 ───
function renderCards(records) {
  const container = document.getElementById('status-cards');
  if (!records.length) {
    container.innerHTML = '<div class="empty-state"><p>아직 데이터가 없습니다. 아래에서 텔레그램 메시지를 입력해주세요.</p></div>';
    return;
  }

  const latest = records[records.length - 1];

  if (activeStrategy === 'vr') {
    const evalInBand = latest.stock_eval >= latest.min_band && latest.stock_eval <= latest.max_band;
    const bandStatus = latest.stock_eval < latest.min_band ? 'out-low' : latest.stock_eval > latest.max_band ? 'out-high' : 'in';
    const bandLabel = bandStatus === 'in' ? '밴드 내' : bandStatus === 'out-low' ? '밴드 하회' : '밴드 상회';

    container.innerHTML = `
      <div class="stat-card">
        <div class="stat-label">V (목표)</div>
        <div class="stat-value">$${fmt(latest.V)}</div>
        <div class="stat-sub">사이클 #${latest.cycle_number} / Day ${latest.cycle_day}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">현재 평가금</div>
        <div class="stat-value ${latest.stock_eval >= latest.V ? 'positive' : 'negative'}">$${fmt(latest.stock_eval)}</div>
        <div class="stat-sub"><span class="band-dot ${bandStatus}"></span> ${bandLabel}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Pool</div>
        <div class="stat-value">$${fmt(latest.Pool)}</div>
        <div class="stat-sub">사용 가능 예수금</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">현재가</div>
        <div class="stat-value">$${fmt(latest.current_price)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">보유 수량</div>
        <div class="stat-value">${latest.current_qty}주</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">밴드 범위</div>
        <div class="stat-value" style="font-size:16px;">$${fmt(latest.min_band)} ~ $${fmt(latest.max_band)}</div>
        <div class="stat-sub">±15%</div>
      </div>
    `;
  } else {
    const retClass = latest.return_rate >= 0 ? 'positive' : 'negative';
    const retSign = latest.return_rate >= 0 ? '+' : '';
    const totalEval = (latest.current_qty * latest.current_price).toFixed(2);
    const totalCost = (latest.current_qty * latest.avg_price).toFixed(2);
    const pnl = (totalEval - totalCost).toFixed(2);

    container.innerHTML = `
      <div class="stat-card">
        <div class="stat-label">수익률</div>
        <div class="stat-value ${retClass}">${retSign}${latest.return_rate}%</div>
        <div class="stat-sub">${latest.tranche_count}/20 회차</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">평가금</div>
        <div class="stat-value">$${fmt(totalEval)}</div>
        <div class="stat-sub">투자원금 $${fmt(totalCost)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">손익</div>
        <div class="stat-value ${pnl >= 0 ? 'positive' : 'negative'}">$${fmt(pnl)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">현재가 / 평단가</div>
        <div class="stat-value" style="font-size:18px;">$${fmt(latest.current_price)} / $${fmt(latest.avg_price)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">보유 수량</div>
        <div class="stat-value">${latest.current_qty}주</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">진행도</div>
        <div class="stat-value">${latest.tranche_count}/20</div>
        <div class="stat-sub" style="margin-top:6px;">
          <div style="width:100%;height:6px;background:var(--c-border);border-radius:3px;overflow:hidden;">
            <div style="width:${latest.tranche_count/20*100}%;height:100%;background:var(--c-primary);border-radius:3px;transition:width .3s;"></div>
          </div>
        </div>
      </div>
    `;
  }
}


// ─── 차트 렌더링 ───
function renderCharts(records) {
  if (!records.length) {
    destroyCharts();
    return;
  }

  const labels = records.map(r => r.date);
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark'
               || window.matchMedia('(prefers-color-scheme: dark)').matches;
  const gridColor = isDark ? 'rgba(148,163,184,0.08)' : 'rgba(148,163,184,0.15)';

  if (activeStrategy === 'vr') {
    renderVRCharts(records, labels, gridColor);
  } else {
    renderInfiniteCharts(records, labels, gridColor);
  }
}

function renderVRCharts(records, labels, gridColor) {
  const commonOpts = {
    responsive: true, maintainAspectRatio: true,
    interaction: { intersect: false, mode: 'index' },
    plugins: { legend: { labels: { usePointStyle: true, pointStyle: 'circle', padding: 16, font: { size: 12 } } } },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 11 } } },
      y: { grid: { color: gridColor }, ticks: { font: { size: 11 }, callback: v => '$' + v.toLocaleString() } }
    }
  };

  // Main: 평가금 + V밴드
  document.getElementById('main-chart-title').textContent = '평가금 & V밴드 추이';
  destroyChart('main');
  mainChart = new Chart(document.getElementById('mainChart'), {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: '최대밴드', data: records.map(r => r.max_band),
          borderColor: 'rgba(239,68,68,0.3)', backgroundColor: 'rgba(239,68,68,0.05)',
          borderWidth: 1, borderDash: [4, 4], pointRadius: 0, fill: false, order: 3,
        },
        {
          label: 'V (목표)', data: records.map(r => r.V),
          borderColor: '#818cf8', backgroundColor: 'transparent',
          borderWidth: 2, borderDash: [6, 3], pointRadius: 0, fill: false, order: 2,
        },
        {
          label: '평가금', data: records.map(r => r.stock_eval),
          borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,0.08)',
          borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: '#10b981',
          fill: true, tension: 0.3, order: 1,
        },
        {
          label: '최소밴드', data: records.map(r => r.min_band),
          borderColor: 'rgba(245,158,11,0.3)', backgroundColor: 'rgba(245,158,11,0.05)',
          borderWidth: 1, borderDash: [4, 4], pointRadius: 0, fill: false, order: 3,
        },
      ]
    },
    options: commonOpts,
  });

  // Sub1: 가격 추이
  document.getElementById('sub-chart-1-title').textContent = '가격 추이';
  destroyChart('sub1');
  subChart1 = new Chart(document.getElementById('subChart1'), {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: '현재가', data: records.map(r => r.current_price),
        borderColor: '#8b5cf6', backgroundColor: 'rgba(139,92,246,0.08)',
        borderWidth: 2, pointRadius: 3, pointBackgroundColor: '#8b5cf6',
        fill: true, tension: 0.3,
      }]
    },
    options: { ...commonOpts, plugins: { ...commonOpts.plugins, legend: { display: false } } },
  });

  // Sub2: Pool 변동
  document.getElementById('sub-chart-2-title').textContent = 'Pool 변동';
  destroyChart('sub2');
  subChart2 = new Chart(document.getElementById('subChart2'), {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Pool', data: records.map(r => r.Pool),
        backgroundColor: records.map(r => r.Pool > 500 ? 'rgba(16,185,129,0.6)' : 'rgba(245,158,11,0.6)'),
        borderRadius: 6, maxBarThickness: 32,
      }]
    },
    options: { ...commonOpts, plugins: { ...commonOpts.plugins, legend: { display: false } } },
  });
}

function renderInfiniteCharts(records, labels, gridColor) {
  const commonOpts = {
    responsive: true, maintainAspectRatio: true,
    interaction: { intersect: false, mode: 'index' },
    plugins: { legend: { labels: { usePointStyle: true, pointStyle: 'circle', padding: 16, font: { size: 12 } } } },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 11 } } },
      y: { grid: { color: gridColor }, ticks: { font: { size: 11 } } }
    }
  };

  // Main: 현재가 vs 평단가
  document.getElementById('main-chart-title').textContent = '현재가 vs 평단가';
  destroyChart('main');
  mainChart = new Chart(document.getElementById('mainChart'), {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: '현재가', data: records.map(r => r.current_price),
          borderColor: '#10b981', borderWidth: 2.5, pointRadius: 4,
          pointBackgroundColor: '#10b981', tension: 0.3,
        },
        {
          label: '평단가', data: records.map(r => r.avg_price),
          borderColor: '#f59e0b', borderWidth: 2, borderDash: [6, 3],
          pointRadius: 3, pointBackgroundColor: '#f59e0b', tension: 0.3,
        },
        {
          label: '목표가 (+20%)', data: records.map(r => +(r.avg_price * 1.2).toFixed(2)),
          borderColor: 'rgba(239,68,68,0.4)', borderWidth: 1, borderDash: [4, 4],
          pointRadius: 0, fill: false,
        },
      ]
    },
    options: {
      ...commonOpts,
      scales: {
        ...commonOpts.scales,
        y: { ...commonOpts.scales.y, ticks: { ...commonOpts.scales.y.ticks, callback: v => '$' + v.toFixed(2) } }
      }
    },
  });

  // Sub1: 수익률 추이
  document.getElementById('sub-chart-1-title').textContent = '수익률 추이';
  destroyChart('sub1');
  subChart1 = new Chart(document.getElementById('subChart1'), {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: '수익률 (%)', data: records.map(r => r.return_rate),
        borderColor: records[records.length - 1].return_rate >= 0 ? '#10b981' : '#ef4444',
        backgroundColor: records[records.length - 1].return_rate >= 0 ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)',
        borderWidth: 2, pointRadius: 3, fill: true, tension: 0.3,
      }]
    },
    options: {
      ...commonOpts,
      plugins: {
        ...commonOpts.plugins, legend: { display: false },
        annotation: { annotations: { zeroLine: { type: 'line', yMin: 0, yMax: 0, borderColor: 'rgba(148,163,184,0.4)', borderWidth: 1, borderDash: [4, 4] } } }
      },
      scales: {
        ...commonOpts.scales,
        y: { ...commonOpts.scales.y, ticks: { ...commonOpts.scales.y.ticks, callback: v => v + '%' } }
      }
    },
  });

  // Sub2: 보유 수량 추이
  document.getElementById('sub-chart-2-title').textContent = '보유 수량 추이';
  destroyChart('sub2');
  subChart2 = new Chart(document.getElementById('subChart2'), {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: '보유수량', data: records.map(r => r.current_qty),
        backgroundColor: 'rgba(99,102,241,0.5)', borderRadius: 6, maxBarThickness: 32,
      }]
    },
    options: {
      ...commonOpts,
      plugins: { ...commonOpts.plugins, legend: { display: false } },
      scales: {
        ...commonOpts.scales,
        y: { ...commonOpts.scales.y, ticks: { ...commonOpts.scales.y.ticks, callback: v => v + '주' } }
      }
    },
  });
}


// ─── 히스토리 테이블 ───
function renderTable(records) {
  const container = document.getElementById('history-table');

  if (!records.length) {
    container.innerHTML = '<div class="empty-state"><p>데이터 없음</p></div>';
    return;
  }

  const reversed = [...records].reverse();

  if (activeStrategy === 'vr') {
    container.innerHTML = `
      <table>
        <thead><tr>
          <th>날짜</th><th>사이클</th><th>Day</th><th>V</th><th>평가금</th>
          <th>현재가</th><th>수량</th><th>Pool</th><th>밴드</th><th>매수/매도</th><th></th>
        </tr></thead>
        <tbody>
          ${reversed.map(r => `
            <tr>
              <td>${r.date}</td>
              <td>#${r.cycle_number}</td>
              <td>${r.cycle_day}</td>
              <td>$${fmt(r.V)}</td>
              <td style="color:${r.stock_eval >= r.V ? '#10b981' : '#ef4444'}">$${fmt(r.stock_eval)}</td>
              <td>$${fmt(r.current_price)}</td>
              <td>${r.current_qty}주</td>
              <td>$${fmt(r.Pool)}</td>
              <td style="font-size:11px;">$${fmt(r.min_band)}~$${fmt(r.max_band)}</td>
              <td>${r.buy_orders || 0}/${r.sell_orders || 0}</td>
              <td><button class="btn-delete-row" onclick="deleteRecord('${r.date}')">✕</button></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  } else {
    container.innerHTML = `
      <table>
        <thead><tr>
          <th>날짜</th><th>회차</th><th>보유수량</th><th>평단가</th>
          <th>현재가</th><th>평가금</th><th>수익률</th><th></th>
        </tr></thead>
        <tbody>
          ${reversed.map(r => {
            const ev = (r.current_qty * r.current_price).toFixed(2);
            const retClass = r.return_rate >= 0 ? 'positive' : 'negative';
            const retSign = r.return_rate >= 0 ? '+' : '';
            return `
              <tr>
                <td>${r.date}</td>
                <td>${r.tranche_count}/20</td>
                <td>${r.current_qty}주</td>
                <td>$${fmt(r.avg_price)}</td>
                <td>$${fmt(r.current_price)}</td>
                <td>$${fmt(ev)}</td>
                <td style="color:${r.return_rate >= 0 ? '#10b981' : '#ef4444'}">${retSign}${r.return_rate}%</td>
                <td><button class="btn-delete-row" onclick="deleteRecord('${r.date}')">✕</button></td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    `;
  }
}


// ─── 텔레그램 메시지 파싱 ───
async function parseMessage() {
  const text = document.getElementById('input-message').value.trim();
  const date = document.getElementById('input-date').value;
  const preview = document.getElementById('parse-preview');
  const previewContent = document.getElementById('parse-preview-content');
  const saveBtn = document.getElementById('btn-save');

  if (!text) { alert('메시지를 입력해주세요.'); return; }
  if (!date) { alert('날짜를 선택해주세요.'); return; }

  try {
    const res = await fetch('/api/dashboard/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, date }),
    });
    const data = await res.json();

    if (data.error) {
      preview.classList.add('show');
      previewContent.textContent = '❌ ' + data.error;
      saveBtn.disabled = true;
      lastParsed = null;
      return;
    }

    lastParsed = data.parsed;
    const stratLabel = data.parsed.strategy === 'vr' ? 'VR' : '무한매수';
    preview.classList.add('show');
    previewContent.textContent =
      `✅ ${stratLabel} - ${data.parsed.ticker} (${data.parsed.date})\n\n` +
      JSON.stringify(data.parsed, null, 2);
    saveBtn.disabled = false;
  } catch (e) {
    preview.classList.add('show');
    previewContent.textContent = '❌ 파싱 오류: ' + e.message;
    saveBtn.disabled = true;
  }
}


async function saveMessage() {
  if (!lastParsed) return;

  try {
    const res = await fetch('/api/dashboard/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ record: lastParsed }),
    });
    const data = await res.json();

    if (data.error) { alert('저장 실패: ' + data.error); return; }

    // 저장 성공 → 데이터 새로고침
    await loadData();

    // 저장된 전략으로 탭 전환
    switchStrategy(lastParsed.strategy, lastParsed.ticker);

    // 입력 초기화
    document.getElementById('input-message').value = '';
    document.getElementById('parse-preview').classList.remove('show');
    document.getElementById('btn-save').disabled = true;
    lastParsed = null;

    // 알림
    showToast('✅ 데이터가 저장되었습니다.');
  } catch (e) {
    alert('저장 오류: ' + e.message);
  }
}


async function deleteRecord(date) {
  if (!confirm(`${date} 데이터를 삭제하시겠습니까?`)) return;

  try {
    await fetch('/api/dashboard/delete', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ strategy: activeStrategy, ticker: activeTicker, date }),
    });
    await loadData();
    renderAll();
    showToast('삭제 완료');
  } catch (e) {
    alert('삭제 오류: ' + e.message);
  }
}


function exportData() {
  window.open('/api/dashboard/export', '_blank');
}


// ─── 유틸 ───
function fmt(n) {
  if (n == null) return '-';
  const num = Number(n);
  return isNaN(num) ? String(n) : num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function destroyChart(name) {
  if (name === 'main' && mainChart) { mainChart.destroy(); mainChart = null; }
  if (name === 'sub1' && subChart1) { subChart1.destroy(); subChart1 = null; }
  if (name === 'sub2' && subChart2) { subChart2.destroy(); subChart2 = null; }
}
function destroyCharts() { destroyChart('main'); destroyChart('sub1'); destroyChart('sub2'); }

function showToast(msg) {
  const el = document.createElement('div');
  el.textContent = msg;
  Object.assign(el.style, {
    position: 'fixed', bottom: '24px', right: '24px', padding: '12px 24px',
    background: 'var(--c-primary)', color: '#fff', borderRadius: '12px',
    fontSize: '14px', fontWeight: '600', zIndex: 9999, boxShadow: '0 8px 24px rgba(0,0,0,.2)',
    animation: 'fadeIn .3s ease',
  });
  document.body.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 300); }, 2500);
}
