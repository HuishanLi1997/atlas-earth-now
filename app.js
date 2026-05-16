/* ==========================================
   此刻地球 — 实时卫星影像展示与壁纸下载
   ========================================== */

// ----- 配置 -----
const CONFIG = {
  baseUrl: 'https://cdn.star.nesdis.noaa.gov/GOES19/ABI/FD',
  previewRes: '1808x1808',
  downloadRes: '5424x5424',
  bands: {
    GEOCOLOR: { name: '真彩色', desc: '可见光合成的真彩色影像' },
    13: { name: '红外夜视', desc: '清洁长波红外，夜间也清晰可见云层' },
    Sandwich: { name: '三明治融合', desc: '红外与可见光融合，突出对流特征' }
  }
};

// ----- 状态 -----
const state = {
  band: 'GEOCOLOR',
  crop: 'original',
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  isDragging: false,
  dragStartX: 0,
  dragStartY: 0,
  lastModified: null,
  image: null,
  highResImage: null,
  canvasWidth: 0,
  canvasHeight: 0,
  stars: [],
  checkInterval: null,
  countdown: 600
};

const canvas = document.getElementById('earth-canvas');
const ctx = canvas.getContext('2d');
const viewer = document.getElementById('viewer');

// ----- 初始化 -----
function init() {
  resizeCanvas();
  window.addEventListener('resize', () => {
    resizeCanvas();
    draw();
  });
  setupBackgroundStars();
  setupControls();
  setupInteractions();
  startAutoCheck();
  loadImage();
}

function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const rect = viewer.getBoundingClientRect();
  state.canvasWidth = rect.width;
  state.canvasHeight = rect.height;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  canvas.style.width = rect.width + 'px';
  canvas.style.height = rect.height + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function setupBackgroundStars() {
  const bg = document.getElementById('stars-bg');
  for (let i = 0; i < 100; i++) {
    const star = document.createElement('div');
    star.className = 'bg-star';
    star.style.left = Math.random() * 100 + '%';
    star.style.top = Math.random() * 100 + '%';
    const s = Math.random() * 2 + 1;
    star.style.width = star.style.height = s + 'px';
    star.style.animationDelay = Math.random() * 4 + 's';
    star.style.animationDuration = (Math.random() * 3 + 2) + 's';
    bg.appendChild(star);
  }
}

// ----- 图像加载 -----
function getImageUrl(band, res, nocache = false) {
  let url = `${CONFIG.baseUrl}/${band}/${res}.jpg`;
  if (nocache) url += '?t=' + Date.now();
  return url;
}

async function loadImage() {
  showLoading(true);
  const url = getImageUrl(state.band, CONFIG.previewRes, true);

  try {
    // 先检查 last-modified
    const headRes = await fetch(url, { method: 'HEAD', mode: 'cors' });
    const lm = headRes.headers.get('last-modified');
    if (lm) {
      state.lastModified = lm;
      document.getElementById('capture-time').textContent = '📷 ' + formatTime(new Date(lm));
    }

    // 加载图像
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });

    state.image = img;
    state.scale = Math.min(
      state.canvasWidth / img.width,
      state.canvasHeight / img.height
    );
    state.offsetX = (state.canvasWidth - img.width * state.scale) / 2;
    state.offsetY = (state.canvasHeight - img.height * state.scale) / 2;

    showLoading(false);
    draw();
  } catch (err) {
    console.error('加载失败:', err);
    document.querySelector('.loader p').textContent = '卫星连接失败，正在重试...';
    setTimeout(loadImage, 5000);
  }
}

function showLoading(show) {
  const overlay = document.getElementById('loading-overlay');
  if (show) {
    overlay.classList.remove('hidden');
  } else {
    overlay.classList.add('hidden');
  }
}

// ----- 绘制 -----
function draw() {
  const w = state.canvasWidth;
  const h = state.canvasHeight;
  ctx.clearRect(0, 0, w, h);

  if (!state.image) {
    // 无图像时画占位圆
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.35, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  ctx.save();
  ctx.translate(state.offsetX, state.offsetY);
  ctx.scale(state.scale, state.scale);

  // 绘制地球图像
  ctx.drawImage(state.image, 0, 0);

  ctx.restore();

  // 绘制裁剪框提示
  drawCropOverlay();
}

function drawCropOverlay() {
  if (state.crop === 'original') return;

  const w = state.canvasWidth;
  const h = state.canvasHeight;
  const img = state.image;
  if (!img) return;

  // 计算图像在画布上的实际显示区域
  const imgDisplayW = img.width * state.scale;
  const imgDisplayH = img.height * state.scale;
  const imgLeft = state.offsetX;
  const imgTop = state.offsetY;
  const imgRight = imgLeft + imgDisplayW;
  const imgBottom = imgTop + imgDisplayH;

  // 计算裁剪框（基于原始图像比例）
  let cropRatio;
  switch (state.crop) {
    case '16:9': cropRatio = 16 / 9; break;
    case '9:16': cropRatio = 9 / 16; break;
    case '1:1': cropRatio = 1; break;
    default: return;
  }

  // 在图像显示区域内计算最大内接裁剪框
  let boxW, boxH;
  if (imgDisplayW / imgDisplayH > cropRatio) {
    boxH = imgDisplayH;
    boxW = boxH * cropRatio;
  } else {
    boxW = imgDisplayW;
    boxH = boxW / cropRatio;
  }

  const boxX = imgLeft + (imgDisplayW - boxW) / 2;
  const boxY = imgTop + (imgDisplayH - boxH) / 2;

  // 绘制遮罩
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  // 上
  ctx.fillRect(0, 0, w, Math.max(0, boxY));
  // 下
  ctx.fillRect(0, Math.min(h, boxY + boxH), w, Math.max(0, h - (boxY + boxH)));
  // 左
  ctx.fillRect(0, boxY, Math.max(0, boxX), boxH);
  // 右
  ctx.fillRect(Math.min(w, boxX + boxW), boxY, Math.max(0, w - (boxX + boxW)), boxH);

  // 绘制边框
  ctx.strokeStyle = 'rgba(102, 126, 234, 0.8)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(boxX, boxY, boxW, boxH);
  ctx.setLineDash([]);

  // 角标
  const cornerSize = 12;
  ctx.fillStyle = '#667eea';
  const corners = [
    [boxX, boxY], [boxX + boxW, boxY],
    [boxX, boxY + boxH], [boxX + boxW, boxY + boxH]
  ];
  corners.forEach(([cx, cy]) => {
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();
  });
}

// ----- 交互 -----
function setupInteractions() {
  // 滚轮缩放
  viewer.addEventListener('wheel', e => {
    e.preventDefault();
    const zoomSpeed = 0.001;
    const delta = -e.deltaY * zoomSpeed;
    const newScale = Math.max(0.5, Math.min(5, state.scale * (1 + delta)));

    // 以鼠标位置为中心缩放
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    state.offsetX = mx - (mx - state.offsetX) * (newScale / state.scale);
    state.offsetY = my - (my - state.offsetY) * (newScale / state.scale);
    state.scale = newScale;

    draw();
  }, { passive: false });

  // 拖拽平移
  viewer.addEventListener('mousedown', e => {
    state.isDragging = true;
    state.dragStartX = e.clientX - state.offsetX;
    state.dragStartY = e.clientY - state.offsetY;
    viewer.style.cursor = 'grabbing';
  });

  window.addEventListener('mousemove', e => {
    if (!state.isDragging) return;
    state.offsetX = e.clientX - state.dragStartX;
    state.offsetY = e.clientY - state.dragStartY;
    draw();
  });

  window.addEventListener('mouseup', () => {
    state.isDragging = false;
    viewer.style.cursor = 'grab';
  });

  // 触摸支持
  viewer.addEventListener('touchstart', e => {
    if (e.touches.length === 1) {
      state.isDragging = true;
      state.dragStartX = e.touches[0].clientX - state.offsetX;
      state.dragStartY = e.touches[0].clientY - state.offsetY;
    }
  }, { passive: false });

  viewer.addEventListener('touchmove', e => {
    if (e.touches.length === 1 && state.isDragging) {
      e.preventDefault();
      state.offsetX = e.touches[0].clientX - state.dragStartX;
      state.offsetY = e.touches[0].clientY - state.dragStartY;
      draw();
    }
  }, { passive: false });

  viewer.addEventListener('touchend', () => {
    state.isDragging = false;
  });
}

// ----- 控制面板 -----
function setupControls() {
  // 波段切换
  document.querySelectorAll('#band-group .ctrl-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#band-group .ctrl-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.band = btn.dataset.band;
      loadImage();
    });
  });

  // 裁剪切换
  document.querySelectorAll('#crop-group .ctrl-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#crop-group .ctrl-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.crop = btn.dataset.crop;
      draw();
    });
  });

  // 刷新
  document.getElementById('refresh-btn').addEventListener('click', () => {
    const btn = document.getElementById('refresh-btn');
    btn.classList.add('spinning');
    loadImage().then(() => {
      setTimeout(() => btn.classList.remove('spinning'), 500);
    });
  });

  // 下载
  document.getElementById('download-btn').addEventListener('click', downloadWallpaper);
}

// ----- 下载壁纸 -----
async function downloadWallpaper() {
  const btn = document.getElementById('download-btn');
  btn.disabled = true;
  btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="spin"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg> 获取高清图...`;

  try {
    // 加载高清图
    const url = getImageUrl(state.band, CONFIG.downloadRes, true);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });

    // 创建裁剪画布
    const cropCanvas = document.createElement('canvas');
    const c = cropCanvas.getContext('2d');

    let cw, ch;
    switch (state.crop) {
      case '16:9':
        if (img.width / img.height > 16 / 9) {
          ch = img.height;
          cw = Math.round(ch * 16 / 9);
        } else {
          cw = img.width;
          ch = Math.round(cw * 9 / 16);
        }
        break;
      case '9:16':
        if (img.width / img.height > 9 / 16) {
          ch = img.height;
          cw = Math.round(ch * 9 / 16);
        } else {
          cw = img.width;
          ch = Math.round(cw * 16 / 9);
        }
        break;
      case '1:1':
        cw = ch = Math.min(img.width, img.height);
        break;
      default:
        cw = img.width;
        ch = img.height;
    }

    cropCanvas.width = cw;
    cropCanvas.height = ch;

    const sx = (img.width - cw) / 2;
    const sy = (img.height - ch) / 2;
    c.drawImage(img, sx, sy, cw, ch, 0, 0, cw, ch);

    // 添加水印
    c.fillStyle = 'rgba(255,255,255,0.15)';
    c.font = '14px sans-serif';
    c.fillText(`Atlas-AI · ${CONFIG.bands[state.band].name} · ${new Date().toISOString().slice(0, 10)}`, 12, ch - 12);

    // 下载
    const link = document.createElement('a');
    link.download = `earth-now-${state.band}-${Date.now()}.jpg`;
    link.href = cropCanvas.toDataURL('image/jpeg', 0.92);
    link.click();

  } catch (err) {
    alert('高清图像下载失败，请稍后重试');
    console.error(err);
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg> 下载壁纸`;
  }
}

// ----- 自动检查更新 -----
function startAutoCheck() {
  // 倒计时显示
  state.countdown = 60;
  setInterval(() => {
    state.countdown--;
    if (state.countdown <= 0) state.countdown = 60;
    const el = document.getElementById('info-next');
    if (el) el.textContent = `${state.countdown} 秒后检查更新`;
  }, 1000);

  // 实际检查
  state.checkInterval = setInterval(async () => {
    try {
      const url = getImageUrl(state.band, CONFIG.previewRes, true);
      const res = await fetch(url, { method: 'HEAD', mode: 'cors' });
      const lm = res.headers.get('last-modified');
      if (lm && lm !== state.lastModified) {
        state.lastModified = lm;
        loadImage();
      }
    } catch (e) {
      // 静默失败
    }
  }, 60000);
}

// ----- 工具函数 -----
function formatTime(date) {
  const pad = n => n.toString().padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())} UTC`;
}

// 启动
init();
