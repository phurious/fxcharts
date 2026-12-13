"""Pine ta.* library.

Vectorized rolling windows via sliding_window_view; explicit Python loops
for inherently recursive indicators (ema/rma seeds, sar, supertrend, ...).
All series are float64 arrays; warmup is NaN; boolean series are 0.0/1.0.
"""
import math

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

from .runtime import NA, first_valid, safe_div, shift


def _int(x):
    """Parser stores ints as floats; coerce lengths/offsets safely.

    TradingView math.round uses half-away-from-zero (not banker's).
    """
    v = float(x)
    return int(math.floor(v + 0.5)) if v >= 0 else int(math.ceil(v - 0.5))


def _roll(a, length, fn):
    length = _int(length)
    a = np.asarray(a, dtype=np.float64)
    n = len(a)
    out = np.full(n, NA)
    if length <= 0 or n < length:
        return out
    w = sliding_window_view(a, length)
    out[length - 1:] = fn(w, axis=-1)
    return out


# -- moving averages ---------------------------------------------------------

def sma(src, length):
    return _roll(src, length, np.mean)


def math_sum(src, length):
    return _roll(src, length, np.sum)


def ema(src, length):
    """EMA with SMA seed (TradingView ta.ema parity)."""
    length = _int(length)
    alpha = 2.0 / (length + 1)
    src = np.asarray(src, dtype=np.float64)
    seed = sma(src, length)
    n = len(src)
    out = np.full(n, NA)
    prev = NA
    for i in range(n):
        if np.isnan(prev):
            if not np.isnan(seed[i]):
                prev = seed[i]
                out[i] = prev
        else:
            x = src[i]
            if np.isnan(x):
                continue
            prev = alpha * x + (1 - alpha) * prev
            out[i] = prev
    return out


def rma(src, length):
    length = _int(length)
    alpha = 1.0 / length
    src = np.asarray(src, dtype=np.float64)
    seed = sma(src, length)
    n = len(src)
    out = np.full(n, NA)
    prev = NA
    for i in range(n):
        if np.isnan(prev):
            if not np.isnan(seed[i]):
                prev = seed[i]
                out[i] = prev
        else:
            x = src[i]
            if np.isnan(x):
                continue
            prev = alpha * x + (1 - alpha) * prev
            out[i] = prev
    return out


def wma(src, length):
    length = _int(length)
    weights = np.arange(1, length + 1, dtype=np.float64)

    def _w(w, axis):
        return np.sum(w * weights, axis=axis) / weights.sum()

    return _roll(src, length, _w)


def vwma(src, volume, length):
    src = np.asarray(src, dtype=np.float64)
    volume = np.asarray(volume, dtype=np.float64)
    return safe_div(sma(src * volume, length), sma(volume, length))


def hma(src, length):
    length = _int(length)
    half = wma(src, max(1, _int(length / 2.0)))
    full = wma(src, length)
    return wma(2.0 * half - full, max(1, _int(np.sqrt(length))))


# -- volatility --------------------------------------------------------------

def tr_(high, low, close, handle_na=True):
    """True Range.

    When ``handle_na`` is True (TradingView default), bars whose previous
    close is na (the first bar, or any bar after a mid-stream gap) fall back
    to ``high - low`` via ``np.fmax`` ignoring the na. When False, those bars
    return na — the second operand of ``np.maximum`` contaminates the result.
    """
    pc = shift(np.asarray(close, dtype=np.float64), 1)
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    # fmax ignores NaN, so the first bar falls back to high - low
    if handle_na:
        return np.fmax(high - low, np.fmax(np.abs(high - pc), np.abs(low - pc)))
    # stricter: np.maximum propagates NaN, so the first bar yields NaN
    return np.where(np.isnan(pc), NA,
                    np.maximum(high - low,
                               np.maximum(np.abs(high - pc), np.abs(low - pc))))


def atr(high, low, close, length):
    return rma(tr_(high, low, close), length)


def stdev(src, length):
    return _roll(src, length, lambda w, axis: np.std(w, axis=axis))


def variance(src, length):
    return _roll(src, length, lambda w, axis: np.var(w, axis=axis))


def dev(src, length):
    def _mad(w, axis):
        m = np.mean(w, axis=axis, keepdims=True)
        return np.mean(np.abs(w - m), axis=axis)

    return _roll(src, length, _mad)


def bb(src, length, mult):
    basis = sma(src, length)
    d = float(mult) * stdev(src, length)
    return basis, basis + d, basis - d


def bbw(src, length, mult):
    basis, upper, lower = bb(src, length, mult)
    return safe_div(upper - lower, basis)


# -- extremes ----------------------------------------------------------------

def highest(src, length):
    return _roll(src, length, np.max)


def lowest(src, length):
    return _roll(src, length, np.min)


def highestbars(src, length):
    def _hb(w, axis):
        return -np.argmax(w[..., ::-1], axis=axis).astype(np.float64)

    return _roll(src, length, _hb)


def lowestbars(src, length):
    def _lb(w, axis):
        return -np.argmin(w[..., ::-1], axis=axis).astype(np.float64)

    return _roll(src, length, _lb)


# -- momentum ----------------------------------------------------------------

def change(src, length=1):
    src = np.asarray(src, dtype=np.float64)
    return src - shift(src, _int(length))


def mom(src, length):
    return change(src, length)


def roc(src, length):
    src = np.asarray(src, dtype=np.float64)
    prev = shift(src, _int(length))
    return 100.0 * safe_div(src - prev, prev)


def cum(src):
    src = np.asarray(src, dtype=np.float64)
    fv = first_valid(src)
    out = np.full(len(src), NA)
    if fv is None:
        return out
    out[fv:] = np.nancumsum(src[fv:])
    return out


# -- oscillators -------------------------------------------------------------

def rsi(src, length):
    ch = change(src, 1)
    up = rma(np.where(np.isnan(ch), NA, np.maximum(ch, 0.0)), length)
    dn = rma(np.where(np.isnan(ch), NA, np.maximum(-ch, 0.0)), length)
    return 100.0 * safe_div(up, up + dn)


def macd(src, fast, slow, signal):
    m = ema(src, fast) - ema(src, slow)
    s = ema(m, signal)
    return m, s, m - s


def stoch(source, high, low, length):
    hh = highest(high, length)
    ll = lowest(low, length)
    return 100.0 * safe_div(np.asarray(source, dtype=np.float64) - ll, hh - ll)


def cci(src, length):
    return safe_div(np.asarray(src, dtype=np.float64) - sma(src, length),
                    0.015 * dev(src, length))


def mfi(src, volume, length):
    src = np.asarray(src, dtype=np.float64)
    volume = np.asarray(volume, dtype=np.float64)
    ch = change(src, 1)
    mf = src * volume
    pos = np.where(np.isnan(ch), NA, np.where(ch > 0, mf, 0.0))
    neg = np.where(np.isnan(ch), NA, np.where(ch < 0, mf, 0.0))
    up = math_sum(pos, length)
    dn = math_sum(neg, length)
    return 100.0 * safe_div(up, up + dn)


def wpr(high, low, close, length):
    hh = highest(high, length)
    ll = lowest(low, length)
    return -100.0 * safe_div(hh - np.asarray(close, dtype=np.float64), hh - ll)


def linreg(src, length, offset=0):
    length = _int(length)
    if length == 1:
        # single-point fit degenerates to the point itself; offset is moot
        return np.asarray(src, dtype=np.float64).copy()
    x = np.arange(length, dtype=np.float64)
    sx = x.sum()
    sxx = (x * x).sum()
    denom = length * sxx - sx * sx

    def _lr(w, axis):
        sy = np.sum(w, axis=axis)
        sxy = np.sum(w * x, axis=axis)
        slope = (length * sxy - sx * sy) / denom
        intercept = (sy - slope * sx) / length
        return intercept + slope * (length - 1 - float(offset))

    return _roll(src, length, _lr)


def correlation(a, b, length):
    a = np.asarray(a, dtype=np.float64)
    b = np.asarray(b, dtype=np.float64)
    cov = sma(a * b, length) - sma(a, length) * sma(b, length)
    denom = np.sqrt(variance(a, length) * variance(b, length))
    return safe_div(cov, denom)


# -- events ------------------------------------------------------------------

def _pair(a, b):
    a = np.asarray(a, dtype=np.float64)
    if not isinstance(b, np.ndarray):
        b = np.full(len(a), float(b))
    return a, np.asarray(b, dtype=np.float64)


def crossover(a, b):
    a, b = _pair(a, b)
    pa, pb = shift(a, 1), shift(b, 1)
    out = ((a > b) & (pa <= pb)).astype(np.float64)
    out[np.isnan(a) | np.isnan(b) | np.isnan(pa) | np.isnan(pb)] = NA
    return out


def crossunder(a, b):
    a, b = _pair(a, b)
    pa, pb = shift(a, 1), shift(b, 1)
    out = ((a < b) & (pa >= pb)).astype(np.float64)
    out[np.isnan(a) | np.isnan(b) | np.isnan(pa) | np.isnan(pb)] = NA
    return out


def cross(a, b):
    up = crossover(a, b)
    dn = crossunder(a, b)
    out = np.fmax(up, dn)
    out[np.isnan(up) & np.isnan(dn)] = NA
    return out


def barssince(cond):
    cond = np.asarray(cond, dtype=np.float64)
    out = np.full(len(cond), NA)
    last = -1
    for i in range(len(cond)):
        if not np.isnan(cond[i]) and cond[i] != 0:
            last = i
        if last >= 0:
            out[i] = float(i - last)
    return out


def valuewhen(cond, src, occurrence=0):
    cond = np.asarray(cond, dtype=np.float64)
    src = np.asarray(src, dtype=np.float64)
    occ = _int(occurrence)
    hits = []
    out = np.full(len(src), NA)
    for i in range(len(src)):
        if not np.isnan(cond[i]) and cond[i] != 0:
            hits.append(src[i])
        if len(hits) > occ:
            out[i] = hits[-1 - occ]
    return out


def _pivot(src, left, right, is_high):
    src = np.asarray(src, dtype=np.float64)
    left, right = _int(left), _int(right)
    n = len(src)
    out = np.full(n, NA)
    win = left + right + 1
    if n < win or left < 0 or right < 0:
        return out
    from numpy.lib.stride_tricks import sliding_window_view as _swv
    # Window j covers src[j : j+win]; center bar i sits at j = i - left.
    centers = np.arange(left, n - right)
    j = centers - left
    w = _swv(src, win)[j]
    valid = ~np.isnan(w).any(axis=1)
    center = src[centers]
    extreme = w.max(axis=1) if is_high else w.min(axis=1)
    unique = (w == center[:, None]).sum(axis=1) == 1
    hit = valid & (center == extreme) & unique
    out[centers[hit] + right] = center[hit]  # confirmed `right` bars later
    return out


def pivothigh(src, left, right):
    return _pivot(src, left, right, is_high=True)


def pivotlow(src, left, right):
    return _pivot(src, left, right, is_high=False)


# -- anchored / stateful -----------------------------------------------------

def vwap(src, volume, time):
    """Volume-weighted average price, anchored to the UTC day."""
    src = np.asarray(src, dtype=np.float64)
    volume = np.asarray(volume, dtype=np.float64)
    day = np.floor(np.asarray(time, dtype=np.float64) / 86400.0)
    out = np.full(len(src), NA)
    cum_pv = 0.0
    cum_v = 0.0
    cur = None
    for i in range(len(src)):
        if cur is None or day[i] != cur:
            cur = day[i]
            cum_pv = 0.0
            cum_v = 0.0
        if not (np.isnan(src[i]) or np.isnan(volume[i])):
            cum_pv += src[i] * volume[i]
            cum_v += volume[i]
        if cum_v > 0:
            out[i] = cum_pv / cum_v
    return out


def sar(high, low, close, start=0.02, inc=0.02, max_af=0.2):
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    n = len(high)
    out = np.full(n, NA)
    if n < 2:
        return out
    uptrend = close[1] >= close[0]
    af = float(start)
    ep = high[1] if uptrend else low[1]
    s = low[0] if uptrend else high[0]
    out[1] = s
    for i in range(2, n):
        if (np.isnan(high[i]) or np.isnan(low[i])
                or np.isnan(high[i - 1]) or np.isnan(low[i - 1])
                or np.isnan(high[i - 2]) or np.isnan(low[i - 2])):
            continue  # skip gap bars; state resumes on the next clean window
        s = s + af * (ep - s)
        if uptrend:
            s = min(s, low[i - 1], low[i - 2])
            if high[i] > ep:
                ep = high[i]
                af = min(float(max_af), af + float(inc))
            if low[i] < s:
                uptrend = False
                s = ep
                ep = low[i]
                af = float(start)
        else:
            s = max(s, high[i - 1], high[i - 2])
            if low[i] < ep:
                ep = low[i]
                af = min(float(max_af), af + float(inc))
            if high[i] > s:
                uptrend = True
                s = ep
                ep = high[i]
                af = float(start)
        out[i] = s
    return out


def supertrend(high, low, close, factor, atr_length):
    """Returns (supertrend, direction); direction -1.0 = uptrend."""
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    a = atr(high, low, close, atr_length)
    mid = (high + low) / 2.0
    upper = mid + float(factor) * a
    lower = mid - float(factor) * a
    n = len(close)
    st = np.full(n, NA)
    direction = np.full(n, NA)
    fu = np.full(n, NA)  # final upper band
    fl = np.full(n, NA)  # final lower band
    started = False
    for i in range(n):
        if np.isnan(a[i]):
            continue
        if not started or np.isnan(fu[i - 1]) or np.isnan(fl[i - 1]):
            # first valid bar, or re-seed after a mid-stream gap
            fu[i] = upper[i]
            fl[i] = lower[i]
            direction[i] = 1.0
            st[i] = fu[i]
            started = True
            continue
        pc = close[i - 1]
        fu[i] = upper[i] if (upper[i] < fu[i - 1] or pc > fu[i - 1]) else fu[i - 1]
        fl[i] = lower[i] if (lower[i] > fl[i - 1] or pc < fl[i - 1]) else fl[i - 1]
        if st[i - 1] == fu[i - 1]:
            direction[i] = -1.0 if close[i] > fu[i] else 1.0
        else:
            direction[i] = 1.0 if close[i] < fl[i] else -1.0
        st[i] = fl[i] if direction[i] < 0 else fu[i]
    return st, direction


# -- Plan 05c additional primitives -------------------------------------------

def slope(src, length=3):
    """OLS slope of src over a rolling window of `length` bars (x = 0..length-1)."""
    length = _int(length)
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA, dtype=np.float64)
    if length < 2 or n < length:
        return out
    x = np.arange(length, dtype=np.float64)
    x_mean = x.mean()
    denom = np.sum((x - x_mean) ** 2)
    if denom == 0:
        return out
    for i in range(length - 1, n):
        window = src[i - length + 1: i + 1]
        if np.any(np.isnan(window)):
            continue
        y_mean = window.mean()
        out[i] = np.sum((x - x_mean) * (window - y_mean)) / denom
    return out


def dema(src, length):
    """Double EMA: 2*EMA(src,length) - EMA(EMA(src,length),length)."""
    e1 = ema(src, length)
    e2 = ema(e1, length)
    return 2.0 * e1 - e2


def tema(src, length):
    """Triple EMA: 3*E1 - 3*E2 + E3 (E1=EMA(src), E2=EMA(E1), E3=EMA(E2))."""
    e1 = ema(src, length)
    e2 = ema(e1, length)
    e3 = ema(e2, length)
    return 3.0 * e1 - 3.0 * e2 + e3


def quema(src, length):
    """Quadruple EMA: 4*E1 - 6*E2 + 4*E3 - E4.

    Fourth member of the DEMA family (binomial coefficients of (1-x)^4),
    continuing DEMA = 2E1 - E2 and TEMA = 3E1 - 3E2 + E3.
    """
    e1 = ema(src, length)
    e2 = ema(e1, length)
    e3 = ema(e2, length)
    e4 = ema(e3, length)
    return 4.0 * e1 - 6.0 * e2 + 4.0 * e3 - e4


def kalman(src, q=0.001, r=0.01, init_cov=1.0):
    """Scalar Kalman filter over src (random-walk level model).

    q = process noise variance (how fast the level is allowed to move),
    r = measurement noise variance (how much to trust each bar),
    init_cov = initial error-covariance guess. Output lags less than a
    windowed MA of similar responsiveness and recovers level on gaps.
    """
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA)
    x = NA
    p = float(init_cov)
    q = float(q)
    r = float(r)
    for i in range(n):
        z = src[i]
        if np.isnan(z):
            continue
        if np.isnan(x):
            x = z
            out[i] = x
            continue
        # predict: level is a random walk, covariance inflates by q
        p = p + q
        # update with measurement z
        k = p / (p + r) if (p + r) > 0 else 0.0
        x = x + k * (z - x)
        p = (1.0 - k) * p
        out[i] = x
    return out


# -- Ehlers / Jurik low-lag family (parity with Fx.IndicatorMath SeriesMath) ------

def jma(src, period=7, phase=50, power=2):
    """Jurik Moving Average — everget canonical (phase 50 / power 2).

    Momentum/acceleration recursion (det0/det1) smooths noise with markedly
    lower lag than an EMA of comparable period. First finite bar seeds the
    recursion; leading bars remain NA.
    """
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA)
    if n == 0 or period < 2:
        return out
    beta = 0.45 * (period - 1) / (0.45 * (period - 1) + 2.0)
    alpha = math.pow(beta, power)
    if phase < -100:
        ph = 0.5
    elif phase > 100:
        ph = 2.5
    else:
        ph = phase / 100.0 + 1.5

    i = 0
    while i < n and np.isnan(src[i]):
        i += 1
    started = False
    ma1 = det0 = ma2 = det1 = jma = 0.0
    for i in range(i, n):
        v = src[i]
        if not started:
            started = True
            ma1 = v; det0 = 0.0; ma2 = v; det1 = 0.0; jma = v
            out[i] = v
            continue
        if np.isnan(v):
            out[i] = jma
            continue
        ma1 = (1 - alpha) * v + alpha * ma1
        det0 = (v - ma1) * (1 - beta) + beta * det0
        ma2 = ma1 + ph * det0
        det1 = (ma2 - jma) * math.pow(1 - alpha, 2) + alpha * alpha * det1
        jma += det1
        out[i] = jma
    return out


def itrend(src, alpha=0.07):
    """Ehlers Instantaneous Trendline — alpha-based IIR (PineScript reference parity).

    5-coefficient recursive smoother matching the canonical PineScript implementation:
      a = alpha
      c1 = a - a**2/4, c2 = a**2/2, c3 = a - 3*a**2/4
      c4 = 2*(1-a), c5 = -(1-a)**2
      itrend = c1*src + c2*src[1] - c3*src[2] + c4*itrend[1] + c5*itrend[2]
    First 7 bars seeded as (src + 2*src[1] + src[2])/4.
    Returns (itrend, trigger) where trigger = 2*itrend - itrend[2].
    """
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    itrend_out = np.full(n, NA)
    trig_out = np.full(n, NA)
    if n < 8:
        return (itrend_out, trig_out)

    a = alpha

    # 5 coefficients matching canonical PineScript:
    # itrend = c1*src + c2*src[1] - c3*src[2] + c4*itrend[1] + c5*itrend[2]
    c1 = a - a**2 / 4
    c2 = a**2 / 2
    c3 = a - 3 * a**2 / 4
    c4 = 2 * (1 - a)
    c5 = -(1 - a)**2

    # Seed: first 7 bars are 3-bar WMA = (src + 2*src[1] + src[2])/4
    # We compute forward, so bar 0 = src[0], bar 1 = WMA, bar 2 = WMA, ...
    itrend_out[0] = src[0]
    for i in range(1, 7):
        if i >= n:
            break
        if i == 1:
            itrend_out[i] = (src[1] + 2 * src[0] + src[0]) / 4
        elif i == 2:
            itrend_out[i] = (src[2] + 2 * src[1] + src[0]) / 4
        else:
            itrend_out[i] = (src[i] + 2 * src[i - 1] + src[i - 2]) / 4

    for i in range(7, n):
        if np.isnan(src[i]):
            itrend_out[i] = itrend_out[i - 1]
            trig_out[i] = trig_out[i - 1]
            continue
        it = (c1 * src[i]
              + c2 * src[i - 1]
              - c3 * src[i - 2]
              + c4 * itrend_out[i - 1]
              + c5 * itrend_out[i - 2])
        itrend_out[i] = it

    # trigger = 2 * itrend - itrend[2] (lag=2)
    for i in range(2, n):
        trig_out[i] = 2 * itrend_out[i] - itrend_out[i - 2]

    return (itrend_out, trig_out)


def _highpass(src, hp_period=125, k=0.707):
    """Ehlers 2-pole high-pass filter (shared by decycler / roof)."""
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA)
    if n == 0 or hp_period < 2 or hp_period > n:
        return out
    start = -1
    for i in range(n):
        if not np.isnan(src[i]):
            start = i
            break
    if start < 0 or start + hp_period >= n:
        return out

    angle = (2.0 * math.pi * k) / hp_period
    sinVal = math.sin(angle)
    cosVal = math.cos(angle)
    eps = 1e-10
    if abs(cosVal) < eps:
        cosSafe = eps * (1.0 if cosVal >= 0 else -1.0)
    else:
        cosSafe = cosVal
    alpha = 1.0 + (sinVal - 1.0) / cosSafe
    oneMinusAlphaHalf = 1.0 - alpha / 2.0
    c = oneMinusAlphaHalf * oneMinusAlphaHalf
    oneMinusAlpha = 1.0 - alpha
    oneMinusAlphaSq = oneMinusAlpha * oneMinusAlpha

    hpPrev2 = src[start]
    hpPrev1 = src[start + 1]
    x2 = src[start]
    x1 = src[start + 1]

    for i in range(start + 2, n):
        current = src[i]
        if np.isnan(current):
            out[i] = 0.0 if np.isnan(out[i - 1]) else out[i - 1]
            continue
        s0 = current * c
        s1 = x1 * (-2.0 * c) + s0
        s2 = x2 * c + s1
        s3 = hpPrev1 * (2.0 * oneMinusAlpha) + s2
        hpVal = hpPrev2 * -oneMinusAlphaSq + s3

        hpPrev2 = hpPrev1
        hpPrev1 = hpVal
        x2 = x1
        x1 = current
        out[i] = hpVal
    return out


def decycler(src, length=60):
    """Ehlers Simple Decycler — 2-pole high-pass *src − hp*, length = cutoff period.

    The alpha formula matches the popular PineScript reference (Ehlers' original
    Decycler/HighPass with 360/length angle). Default period 60 bars.
    First 2 bars seeded as src; warmup converges over ~1×length.
    """
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA)
    if n < 3 or length < 2:
        return out

    angle = 2.0 * math.pi / length
    cos_a = math.cos(angle)
    sin_a = math.sin(angle)
    eps = 1e-10
    if abs(cos_a) < eps:
        cos_a = eps * (1.0 if cos_a >= 0 else -1.0)
    alpha1 = (cos_a + sin_a - 1.0) / cos_a
    c = (1.0 - alpha1 / 2.0) ** 2
    one_minus_alpha = 1.0 - alpha1
    one_minus_alpha_sq = one_minus_alpha ** 2

    src_prev = src[0]   # src[1]
    src_prev2 = src[0]  # src[2]
    hp_prev = 0.0       # hp[1]
    hp_prev2 = 0.0      # hp[2]

    # bar 0 — seed
    out[0] = src[0]

    for i in range(1, n):
        v = src[i]
        if np.isnan(v):
            out[i] = out[i - 1] if np.isfinite(out[i - 1]) else NA
            continue
        if i == 1:
            out[i] = v
            src_prev2 = src_prev
            src_prev = v
            hp_prev2 = hp_prev
            hp_prev = 0.0
            continue
        hp_val = (c * (v - 2.0 * src_prev + src_prev2)
                  + 2.0 * one_minus_alpha * hp_prev
                  - one_minus_alpha_sq * hp_prev2)
        out[i] = v - hp_val
        src_prev2, src_prev = src_prev, v
        hp_prev2, hp_prev = hp_prev, hp_val

    return out


def roof(src, hp_period=48, lp_period=10):
    """Ehlers Roofing filter — 2-pole high-pass then SuperSmoother low-pass."""
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    hp = _highpass(src, hp_period, 0.5)
    out = np.full(n, NA)

    start = -1
    for i in range(n):
        if np.isfinite(hp[i]):
            start = i
            break
    if start < 0 or start + 2 >= n:
        return out

    a1 = math.exp(-1.414 * math.pi / lp_period)
    b1 = 2 * a1 * math.cos(1.414 * math.pi / lp_period)
    c2 = b1
    c3 = -a1 * a1
    c1 = 1 - c2 - c3

    out[start] = hp[start]
    out[start + 1] = hp[start + 1]
    for i in range(start + 2, n):
        if np.isnan(hp[i]) or np.isnan(hp[i - 1]):
            out[i] = out[i - 1]
            continue
        out[i] = c1 * (hp[i] + hp[i - 1]) * 0.5 + c2 * out[i - 1] + c3 * out[i - 2]
    return out


def elegant(src, band_edge=20):
    """Ehlers Elegant Oscillator (TASC Feb 2022) — bounded, zero-centered."""
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA)
    if n < 52 or band_edge <= 0:
        return out
    band_edge = min(band_edge, n)

    deriv = np.full(n, NA, dtype=np.float64)
    if n > 2:
        deriv[2:] = src[2:] - src[:-2]

    # Vectorized 50-tap RMS via a sliding window (legacy: 50-iteration
    # Python loop per bar). (e2-1)/(e2+1) == tanh(nd).
    ifish = np.full(n, NA, dtype=np.float64)
    if n > 50:
        from numpy.lib.stride_tricks import sliding_window_view as _swv
        w = _swv(deriv, 50)[1:]              # window ending at i = 50..n-1
        rms = np.sqrt(np.mean(w * w, axis=1))
        nd = np.divide(deriv[50:], rms,
                       out=np.zeros(n - 50), where=rms != 0)
        ifish[50:] = np.tanh(nd)

    a1 = math.exp(-1.414 * math.pi / band_edge)
    b1 = 2.0 * a1 * math.cos(1.414 * math.pi / band_edge)
    c2 = b1
    c3 = -a1 * a1
    c1 = 1.0 - c2 - c3

    ss = np.full(n, NA, dtype=np.float64)
    for i in range(50 + band_edge, n):
        if np.isnan(ifish[i]) or np.isnan(ifish[i - 1]):
            continue
        prev1 = ifish[i - 1] if np.isnan(ss[i - 1]) else ss[i - 1]
        prev2 = prev1 if np.isnan(ss[i - 2]) else ss[i - 2]
        ss[i] = c1 * (ifish[i] + ifish[i - 1]) / 2.0 + c2 * prev1 + c3 * prev2
    return ss


def shma(src, length):
    """Smoothed HMA: HMA(HMA(src, length), 9)."""
    return hma(hma(src, length), 9)


def mcginley(src, length=14, k=0.6):
    length = _int(length)
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA, dtype=np.float64)
    if n < length:
        return out
    start = 0
    while start < n and np.isnan(src[start]):
        start += 1
    seed_end = start + length
    if seed_end > n:
        return out
    prev = float(np.nanmean(src[start:seed_end]))
    out[seed_end - 1] = prev
    for i in range(seed_end, n):
        price = src[i]
        if np.isnan(price):
            out[i] = prev
            continue
        ratio = price / prev if prev != 0 else 1.0
        denom = k * length * (ratio ** 4)
        denom = denom if denom > 1e-8 else 1e-8
        prev = prev + (price - prev) / denom
        out[i] = prev
    return out


def zlema(src, length):
    """Simple zero-lag EMA: EMA(2*src - src[lag], length), lag = floor((length-1)/2)."""
    length = _int(length)
    src = np.asarray(src, dtype=np.float64)
    lag = max(0, (length - 1) // 2)
    return ema(2.0 * src - shift(src, lag), length)


def szlema(src, length, smooth=10):
    """ZLEMA smoothed with HMA(smooth). Matches FxUnifiedEngine SZLEMA{N} (smooth=10)."""
    return hma(zlema(src, length), smooth)


def adx(high, low, close, length=14):
    length = _int(length)
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    up = high - shift(high, 1)
    dn = shift(low, 1) - low
    plus_dm = np.where((up > dn) & (up > 0), up, 0.0)
    minus_dm = np.where((dn > up) & (dn > 0), dn, 0.0)
    tr = tr_(high, low, close)
    atr_ = rma(tr, length)
    plus_di_raw = rma(plus_dm, length)
    minus_di_raw = rma(minus_dm, length)
    plus_di = np.where(atr_ > 0, 100.0 * safe_div(plus_di_raw, atr_), 0.0)
    minus_di = np.where(atr_ > 0, 100.0 * safe_div(minus_di_raw, atr_), 0.0)
    di_sum = plus_di + minus_di
    dx = np.where(di_sum > 0, 100.0 * np.abs(plus_di - minus_di) / np.where(di_sum == 0, 1.0, di_sum), 0.0)
    adx_ = rma(dx, length)
    return adx_, plus_di, minus_di


def smi(high, low, close, k_period=9, d_period=3, ema_period=3):
    k_period = _int(k_period)
    d_period = _int(d_period)
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    hh = highest(high, k_period)
    ll = lowest(low, k_period)
    rel_range = close - (hh + ll) / 2.0
    hl_range = hh - ll
    d_rel = ema(ema(rel_range, d_period), d_period)
    d_hl = ema(ema(hl_range, d_period), d_period)
    smi_ = 200.0 * safe_div(d_rel, d_hl)
    smi_signal = ema(smi_, ema_period)
    return smi_, smi_signal


def ift_rsi(src, length=14):
    x = 0.1 * (rsi(src, length) - 50.0)
    return np.tanh(x)


def hma_rsi(src, length=14, smooth=9):
    src = np.asarray(src, dtype=np.float64)
    ch = change(src, 1)
    up = np.maximum(hma(np.maximum(ch, 0.0), length), 0.0)
    down = np.maximum(hma(np.maximum(-ch, 0.0), length), 0.0)
    hrsi = 100.0 - safe_div(100.0, 1.0 + safe_div(up, down))
    signal = np.clip(hma(hrsi, smooth), 0.0, 100.0)
    return hrsi, signal


def derivative(src, rsi_len=30, ema1=10, ema2=4, sma_len=8):
    smoothed = ema(ema(rsi(src, rsi_len), ema1), ema2)
    baseline = sma(smoothed, sma_len)
    return smoothed - baseline


def _velocity_raw(src, lookback):
    lookback = _int(lookback)
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA, dtype=np.float64)
    for i in range(lookback, n):
        window = src[i - lookback:i + 1]
        if np.any(np.isnan(window)):
            continue
        s = 0.0
        for j in range(1, lookback + 1):
            s += (src[i] - src[i - j]) / j
        out[i] = s / lookback
    return out


def velocity(src, lookback=6, ema_length=9):
    return ema(_velocity_raw(src, lookback), ema_length) * 10000.0


def acceleration(src, lookback=6, ema_length=9):
    lookback = _int(lookback)
    vraw = _velocity_raw(src, lookback)
    n = len(vraw)
    out = np.full(n, NA, dtype=np.float64)
    for i in range(2 * lookback, n):
        ok = True
        s = 0.0
        for j in range(1, lookback + 1):
            a = vraw[i]
            b = vraw[i - j]
            if np.isnan(a) or np.isnan(b):
                ok = False
                break
            s += (a - b) / j
        if ok:
            out[i] = (s / lookback) * 10000.0
    return out


def hma_diff(src, len_x=4, len_y=9):
    return hma(src, len_x) - hma(src, len_y)


def fisher(src, length=9, smooth=3):
    length = _int(length)
    src = np.asarray(src, dtype=np.float64)
    hh = highest(src, length)
    ll = lowest(src, length)
    rng = hh - ll
    x = np.where(rng > 1e-12, 2.0 * safe_div(src - ll, rng) - 1.0, 0.0)
    x = np.clip(x, -0.999, 0.999)
    fisher_raw = 0.5 * np.log(safe_div(1.0 + x, 1.0 - x))
    trigger = ema(fisher_raw, smooth)
    return trigger, fisher_raw


def zscore(src, length=20):
    src = np.asarray(src, dtype=np.float64)
    return safe_div(src - sma(src, length), stdev(src, length))


def hurst(src, window=40, max_lag=20):
    """Sliding-window Hurst exponent via lag-regression of log(std(diff)).

    Vectorized across all windows per lag (sliding_window_view + axis std);
    results are identical to the legacy per-window Python double loop.
    """
    window = _int(window)
    max_lag = _int(max_lag)
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA, dtype=np.float64)
    logp = np.log(np.where(src > 0, src, np.nan))
    if n < window or window < 3:
        return out
    from numpy.lib.stride_tricks import sliding_window_view as _swv
    R = _swv(logp, window)          # row r == logp[r : r+window]
    m = R.shape[0]
    valid = ~np.isnan(R).any(axis=1)
    # Legacy guard set: 2 <= lag, len(diffs) = window-lag >= 2, lag <= max_lag.
    lags = [L for L in range(2, min(max_lag, window - 2) + 1)]
    if len(lags) < 3:
        return out
    xs = np.log(np.asarray(lags, dtype=np.float64))
    Y = np.full((len(lags), m), np.nan)
    for j, L in enumerate(lags):
        d = R[:, L:] - R[:, :-L]
        s = np.std(d, axis=1, ddof=1)
        ok = valid & (s > 1e-12)
        Y[j, ok] = np.log(s[ok])
    okmask = ~np.isnan(Y)                       # (lag, window)
    kcnt = okmask.sum(axis=0)
    x_mean_all = xs.mean()
    denom_const = ((xs - x_mean_all) ** 2).sum()
    if denom_const == 0:
        return out
    safe_k = np.maximum(kcnt, 1)
    xm = np.where(okmask, xs[:, None], 0.0).sum(axis=0) / safe_k
    ym = np.where(okmask, Y, 0.0).sum(axis=0) / safe_k
    dx = np.where(okmask, xs[:, None] - xm[None, :], 0.0)
    dy = np.where(okmask, Y - ym[None, :], 0.0)
    denom = (dx * dx).sum(axis=0)
    eligible = valid & (kcnt >= 3) & (denom != 0)
    slope = np.divide((dx * dy).sum(axis=0), denom,
                      out=np.full(m, np.nan), where=(denom != 0))
    out[window - 1:] = np.where(eligible, slope, NA)[:n - window + 1]
    return out


def zl_hurst(src, window=20):
    """Fractal-dimension Hurst variant with ZLEMA-smoothed short/long ranges."""
    window = _int(window)
    src = np.asarray(src, dtype=np.float64)
    long_len = window * 2
    hh1 = highest(src, window)
    ll1 = lowest(src, window)
    n1 = safe_div(hh1 - ll1, float(window))
    n2 = shift(n1, window)
    hh3 = highest(src, long_len)
    ll3 = lowest(src, long_len)
    n3 = safe_div(hh3 - ll3, float(long_len))
    n1_zl = zlema(n1, window)
    n2_zl = zlema(n2, window)
    n3_zl = zlema(n3, window)
    combined = n1_zl + n2_zl
    d = safe_div(np.log(np.where(combined > 0, combined, np.nan)) -
                 np.log(np.where(n3_zl > 0, n3_zl, np.nan)), np.log(2.0))
    return np.clip(2.0 - d, 0.0, 1.0)


def _supersmoother(src, period=10):
    period = _int(period)
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA, dtype=np.float64)
    a1 = np.exp(-1.414 * np.pi / period)
    b1 = 2.0 * a1 * np.cos(1.414 * np.pi / period)
    c2 = b1
    c3 = -a1 * a1
    c1 = 1.0 - c2 - c3
    for i in range(n):
        if np.isnan(src[i]):
            continue
        s1 = src[i - 1] if i >= 1 and not np.isnan(src[i - 1]) else src[i]
        p1 = out[i - 1] if i >= 1 and not np.isnan(out[i - 1]) else src[i]
        p2 = out[i - 2] if i >= 2 and not np.isnan(out[i - 2]) else src[i]
        out[i] = c1 * (src[i] + s1) / 2.0 + c2 * p1 + c3 * p2
    return out


def ci_ss(high, low, close, length=14, smooth_period=10):
    """Choppiness Index smoothed via a 2-pole Ehlers SuperSmoother."""
    length = _int(length)
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    tr = tr_(high, low, close)
    sum_tr = _roll(tr, length, np.sum)
    hh = highest(high, length)
    ll = lowest(low, length)
    rng = hh - ll
    ci = np.where(rng > 1e-12, 100.0 * safe_div(np.log10(safe_div(sum_tr, rng)), np.log10(length)), 0.0)
    return _supersmoother(ci, smooth_period)


def zl_psar(high, low, close, start=0.03, inc=0.03, max_af=0.22):
    st = sar(high, low, close, start, inc, max_af)
    smoothed = (st + shift(st, 1)) / 2.0
    close = np.asarray(close, dtype=np.float64)
    up = np.where(close > smoothed, 1.0, 0.0)
    return smoothed, up


def connors_rsi(src, rsi_len=3, streak_len=2, rank_len=100):
    rsi_len = _int(rsi_len)
    streak_len = _int(streak_len)
    rank_len = _int(rank_len)
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    ch = change(src, 1)
    r1 = rsi(src, rsi_len)
    streak = np.full(n, NA, dtype=np.float64)
    cur = 0.0
    for i in range(n):
        if np.isnan(ch[i]):
            streak[i] = NA
            cur = 0.0
            continue
        if ch[i] > 0:
            cur = cur + 1 if cur >= 0 else 1.0
        elif ch[i] < 0:
            cur = cur - 1 if cur <= 0 else -1.0
        else:
            cur = 0.0
        streak[i] = cur
    r2 = rsi(streak + 50.0, streak_len)
    roc1 = roc(src, 1)
    pct_rank = np.full(n, NA, dtype=np.float64)
    for i in range(rank_len - 1, n):
        window = roc1[i - rank_len + 1:i + 1]
        if np.isnan(window[-1]) or np.any(np.isnan(window)):
            continue
        pct_rank[i] = 100.0 * np.sum(window < window[-1]) / (rank_len - 1) if rank_len > 1 else 50.0
    return (r1 + r2 + pct_rank) / 3.0


def stc(src, fast=12, slow=26, cycle=10, smooth=3):
    fast = _int(fast)
    slow = _int(slow)
    cycle = _int(cycle)
    smooth = _int(smooth)
    macd_line = ema(src, fast) - ema(src, slow)
    ll1 = lowest(macd_line, cycle)
    hh1 = highest(macd_line, cycle)
    stoch1 = 100.0 * safe_div(macd_line - ll1, hh1 - ll1)
    d1 = ema(stoch1, smooth)
    ll2 = lowest(d1, cycle)
    hh2 = highest(d1, cycle)
    stoch2 = 100.0 * safe_div(d1 - ll2, hh2 - ll2)
    return np.clip(ema(stoch2, smooth), 0.0, 100.0)


def tii(src, major_len=60, minor_len=30):
    major_len = _int(major_len)
    minor_len = _int(minor_len)
    src = np.asarray(src, dtype=np.float64)
    centerline = hma(src, major_len)
    above = np.where(src > centerline, 1.0, 0.0)
    above = np.where(np.isnan(centerline), NA, above)
    n = len(src)
    out = np.full(n, NA, dtype=np.float64)
    for i in range(minor_len - 1, n):
        window = above[i - minor_len + 1:i + 1]
        if np.any(np.isnan(window)):
            continue
        out[i] = 100.0 * np.sum(window) / minor_len
    return out


def zl_smi(high, low, close, k_period=10, smooth=9, signal=3):
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    k_period = _int(k_period)
    hh = highest(high, k_period)
    ll = lowest(low, k_period)
    rel_range = close - (hh + ll) / 2.0
    hl_range = hh - ll
    d_rel = zlema(zlema(rel_range, smooth), smooth)
    d_hl = zlema(zlema(hl_range, smooth), smooth)
    smi_ = 200.0 * safe_div(d_rel, d_hl)
    smi_signal = ema(smi_, signal)
    return smi_, smi_signal


def zl_fisher(src, length=9):
    length = _int(length)
    src = np.asarray(src, dtype=np.float64)
    scaled = np.clip(0.1 * (rsi(src, length) - 50.0), -0.999, 0.999)
    zl = zlema(scaled, length)
    zl = np.clip(zl, -0.999, 0.999)
    fisher_ = 0.5 * np.log(safe_div(1.0 + zl, 1.0 - zl))
    trigger = ema(fisher_, 2)
    return fisher_, trigger


def zl_chop(high, low, close, length=9):
    length = _int(length)
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    tr = tr_(high, low, close)
    zl_sum_tr = zlema(tr, length) * (length - 1)
    smooth_high = zlema(high, 3)
    smooth_low = zlema(low, 3)
    hh = highest(smooth_high, length - 1)
    ll = lowest(smooth_low, length - 1)
    rng = hh - ll
    val = 100.0 * safe_div(np.log10(safe_div(zl_sum_tr, np.where(rng > 1e-12, rng, np.nan))), np.log10(length - 1))
    return np.clip(val, 0.0, 100.0)


def atr_pct_rank(high, low, close, atr_len=14, rank_len=100):
    rank_len = _int(rank_len)
    atr_ = atr(high, low, close, atr_len)
    n = len(atr_)
    out = np.full(n, NA, dtype=np.float64)
    for i in range(rank_len - 1, n):
        window = atr_[i - rank_len + 1:i + 1]
        if np.any(np.isnan(window)):
            continue
        out[i] = 100.0 * np.sum(window <= window[-1]) / rank_len
    return out


def zl_vol_ratio(high, low, close, atr_len=14, ma_len=40):
    atr_ = atr(high, low, close, atr_len)
    return safe_div(atr_, hma(atr_, ma_len))


def macd_4_9(src, fast=4, slow=9, signal=4):
    macd_line = sma(src, fast) - sma(src, slow)
    signal_line = sma(macd_line, signal)
    return macd_line, signal_line, macd_line - signal_line


def zl_macd(src, fast=12, slow=26, signal=9):
    macd_line = zlema(src, fast) - zlema(src, slow)
    signal_line = ema(macd_line, signal)
    return macd_line, signal_line, macd_line - signal_line


def mfe_decay_vel(close, length=10):
    """Long-side MFE decay velocity: (peak-since-entry - cur)/bars_since_peak * 10000.

    `length` bounds the lookback window used to establish the rolling peak
    (a bounded proxy for "since entry" in a chartable, stateless context).
    """
    length = _int(length)
    close = np.asarray(close, dtype=np.float64)
    n = len(close)
    out = np.full(n, NA, dtype=np.float64)
    for i in range(length, n):
        window = close[i - length:i + 1]
        if np.any(np.isnan(window)):
            continue
        peak_idx = int(np.argmax(window))
        bars_since = len(window) - 1 - peak_idx
        peak = window[peak_idx]
        if bars_since == 0:
            out[i] = 0.0
        else:
            out[i] = (peak - close[i]) / bars_since * 10000.0
    return out


def mfe_decay_vel_short(close, length=10):
    """Short-side MFE decay velocity: (cur - trough-since-entry)/bars_since_trough * 10000."""
    length = _int(length)
    close = np.asarray(close, dtype=np.float64)
    n = len(close)
    out = np.full(n, NA, dtype=np.float64)
    for i in range(length, n):
        window = close[i - length:i + 1]
        if np.any(np.isnan(window)):
            continue
        trough_idx = int(np.argmin(window))
        bars_since = len(window) - 1 - trough_idx
        trough = window[trough_idx]
        if bars_since == 0:
            out[i] = 0.0
        else:
            out[i] = (close[i] - trough) / bars_since * 10000.0
    return out


def vel_flips_60m(src, lookback=6, ema_length=9, window=60):
    """Rolling count of velocity sign flips over the trailing `window` bars."""
    window = _int(window)
    vel = velocity(src, lookback, ema_length)
    n = len(vel)
    sign = np.where(np.isnan(vel), NA, np.sign(vel))
    out = np.full(n, NA, dtype=np.float64)
    if n < 2:
        return out
    # Pairwise flip indicator, then a rolling sum over the trailing window.
    a, b = sign[1:], sign[:-1]
    with np.errstate(invalid="ignore"):
        flip = ((a != b) & (a != 0) & (b != 0)
                & ~np.isnan(a) & ~np.isnan(b)).astype(np.float64)
    flips = _roll(np.concatenate(([0.0], flip)), window, np.sum)
    bad = _roll(np.isnan(sign).astype(np.float64), window, np.sum)
    out[window:] = np.where(bad[window:] == 0, flips[window:], NA)
    return out


# -- TradingView v6 parity surface -------------------------------------------
# Standard ta.* built-ins added for Pine v6 parity. Series in/out conventions
# match the rest of this module: float64 arrays, NaN warmup, tuples for
# multi-return, 0.0/1.0 arrays for booleans. OHLCV are EXPLICIT params; the
# transpiler's _TA_IMPLICIT list wires them at the call site.


def accdist(high, low, close, volume):
    """Accumulation/Distribution line (TV ta.accdist)."""
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    volume = np.asarray(volume, dtype=np.float64)
    rng = high - low
    with np.errstate(invalid="ignore", divide="ignore"):
        mfm = np.where(rng == 0, 0.0, ((close - low) - (high - close)) / rng)
    mfv = np.where(np.isnan(mfm) | np.isnan(volume), 0.0, mfm * volume)
    return np.cumsum(mfv)


def alma(src, length, offset=0.85, sigma=6):
    """Arnaud Legoux Moving Average (TV ta.alma)."""
    length = _int(length)
    src = np.asarray(src, dtype=np.float64)
    m = math.floor(float(offset) * (length - 1))
    s = length / float(sigma)
    w = np.exp(-((np.arange(length) - m) ** 2) / (2 * s * s))
    w = w / w.sum()

    def _alma(win, axis=-1):
        return np.sum(win * w, axis=axis)

    return _roll(src, length, _alma)


def cmo(src, length):
    """Chande Momentum Oscillator (TV ta.cmo)."""
    src = np.asarray(src, dtype=np.float64)
    d = np.diff(src, prepend=NA)
    up = np.where(d > 0, d, 0.0)
    dn = np.where(d < 0, -d, 0.0)
    su = math_sum(up, length)
    sd = math_sum(dn, length)
    with np.errstate(invalid="ignore", divide="ignore"):
        out = np.where(su + sd == 0, 0.0, 100.0 * (su - sd) / (su + sd))
    out[np.isnan(su)] = NA
    return out


def cog(src, length):
    """Center of Gravity oscillator (TV ta.cog)."""
    length = _int(length)
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA)
    weights = np.arange(1, length + 1, dtype=np.float64)
    for i in range(length - 1, n):
        win = src[i - length + 1:i + 1]
        denom = win.sum()
        out[i] = NA if denom == 0 else -float(np.sum(win * weights) / denom)
    return out


def dmi(diLength, adxSmoothing, high, low, close):
    """Directional Movement Index (TV ta.dmi) -> (+DI, -DI, ADX)."""
    diLength = _int(diLength)
    adxSmoothing = _int(adxSmoothing)
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    n = len(close)
    up = high - shift(high, 1)
    dn = shift(low, 1) - low
    plus_dm = np.where((up > dn) & (up > 0), up, 0.0)
    minus_dm = np.where((dn > up) & (dn > 0), dn, 0.0)
    plus_dm[:1] = 0.0
    minus_dm[:1] = 0.0
    trur = rma(tr_(high, low, close), diLength)
    with np.errstate(invalid="ignore", divide="ignore"):
        plus = np.where(trur == 0, 0.0, 100.0 * rma(plus_dm, diLength) / trur)
        minus = np.where(trur == 0, 0.0, 100.0 * rma(minus_dm, diLength) / trur)
        s = plus + minus
        dx = np.where(s == 0, 0.0, 100.0 * np.abs(plus - minus) / s)
    dx[np.isnan(trur)] = NA
    plus[np.isnan(trur)] = NA
    minus[np.isnan(trur)] = NA
    return plus, minus, rma(dx, adxSmoothing)


def falling(src, length):
    """True when src strictly decreased for `length` bars (TV ta.falling)."""
    src = np.asarray(src, dtype=np.float64)
    length = _int(length)
    n = len(src)
    out = np.zeros(n)
    d = np.diff(src)
    for i in range(length, n):
        seg = d[i - length + 1:i + 1]
        out[i] = 1.0 if (not np.isnan(seg).any()) and (seg < 0).all() else 0.0
    return out


def rising(src, length):
    """True when src strictly increased for `length` bars (TV ta.rising)."""
    src = np.asarray(src, dtype=np.float64)
    length = _int(length)
    n = len(src)
    out = np.zeros(n)
    d = np.diff(src)
    for i in range(length, n):
        seg = d[i - length + 1:i + 1]
        out[i] = 1.0 if (not np.isnan(seg).any()) and (seg > 0).all() else 0.0
    return out


def iii(length, high, low, close, volume):
    """Intraday Intensity Index (TV ta.iii)."""
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    volume = np.asarray(volume, dtype=np.float64)
    denom = (high - low) * volume
    with np.errstate(invalid="ignore", divide="ignore"):
        ii = np.where(denom == 0, 0.0, (2 * close - high - low) / denom)
    return math_sum(ii, length)


def kc(src, length, mult, high, low, close, useTR=True):
    """Keltner Channels (TV ta.kc) -> (middle, upper, lower)."""
    basis = ema(src, length)
    if useTR:
        rng = atr(high, low, close, length)
    else:
        rng = math_sum(np.asarray(high, dtype=np.float64)
                       - np.asarray(low, dtype=np.float64), length) / _int(length)
    upper = basis + float(mult) * rng
    lower = basis - float(mult) * rng
    return basis, upper, lower


def kcw(src, length, mult, high, low, close, useTR=True):
    """Keltner Channels Width (TV ta.kcw)."""
    basis, upper, lower = kc(src, length, mult, high, low, close, useTR)
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(basis == 0, NA, (upper - lower) / basis)


import builtins as _builtins


def max(*args, **kwargs):  # noqa: A001 - Pine name shadows builtin
    """Rolling maximum (TV ta.max); falls back to builtin for scalar use."""
    if (len(args) == 2 and not kwargs and hasattr(args[0], "__len__")
            and isinstance(args[1], (int, float))):
        return _roll(args[0], args[1], np.nanmax)
    return _builtins.max(*args, **kwargs)


def min(*args, **kwargs):  # noqa: A001 - Pine name shadows builtin
    """Rolling minimum (TV ta.min); falls back to builtin for scalar use."""
    if (len(args) == 2 and not kwargs and hasattr(args[0], "__len__")
            and isinstance(args[1], (int, float))):
        return _roll(args[0], args[1], np.nanmin)
    return _builtins.min(*args, **kwargs)


def median(src, length):
    """Rolling median (TV ta.median)."""
    return _roll(src, length, np.median)


def mode(src, length):
    """Rolling mode, ties -> smallest value (TV ta.mode)."""
    length = _int(length)
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA)
    for i in range(length - 1, n):
        win = src[i - length + 1:i + 1]
        vals, counts = np.unique(win, return_counts=True)
        out[i] = float(vals[np.argmax(counts)])
    return out


def range(*args):  # noqa: A001 - Pine name shadows builtin
    """Rolling (max - min) (TV ta.range); falls back to builtin range."""
    if (len(args) == 2 and hasattr(args[0], "__len__")
            and isinstance(args[1], (int, float))):
        return _roll(args[0], args[1],
                     lambda w, axis=-1: np.nanmax(w, axis=axis)
                     - np.nanmin(w, axis=axis))
    return _builtins.range(*args)


def nvi(close, volume):
    """Negative Volume Index (TV ta.nvi)."""
    close = np.asarray(close, dtype=np.float64)
    volume = np.asarray(volume, dtype=np.float64)
    n = len(close)
    out = np.full(n, NA)
    prev = 1.0
    for i in range(n):
        if i == 0:
            out[i] = prev
            continue
        if np.isnan(close[i]) or np.isnan(close[i - 1]):
            out[i] = prev
            continue
        if volume[i] < volume[i - 1]:
            prev = prev * (1.0 + (close[i] - close[i - 1]) / close[i - 1])
        out[i] = prev
    return out


def pvi(close, volume):
    """Positive Volume Index (TV ta.pvi)."""
    close = np.asarray(close, dtype=np.float64)
    volume = np.asarray(volume, dtype=np.float64)
    n = len(close)
    out = np.full(n, NA)
    prev = 1.0
    for i in range(n):
        if i == 0:
            out[i] = prev
            continue
        if np.isnan(close[i]) or np.isnan(close[i - 1]):
            out[i] = prev
            continue
        if volume[i] > volume[i - 1]:
            prev = prev * (1.0 + (close[i] - close[i - 1]) / close[i - 1])
        out[i] = prev
    return out


def pvt(close, volume):
    """Price-Volume Trend (TV ta.pvt)."""
    close = np.asarray(close, dtype=np.float64)
    volume = np.asarray(volume, dtype=np.float64)
    prev = shift(close, 1)
    with np.errstate(invalid="ignore", divide="ignore"):
        chg = np.where(prev == 0, 0.0, (close - prev) / prev)
    chg = np.where(np.isnan(chg) | np.isnan(volume), 0.0, chg * volume)
    return np.cumsum(chg)


def obv(close, volume):
    """On Balance Volume (TV ta.obv)."""
    close = np.asarray(close, dtype=np.float64)
    volume = np.asarray(volume, dtype=np.float64)
    d = np.diff(close, prepend=NA)
    signed = np.where(d > 0, volume, np.where(d < 0, -volume, 0.0))
    signed = np.where(np.isnan(signed), 0.0, signed)
    return np.cumsum(signed)


def percentile_linear_interpolation(src, length, percentage):
    """Rolling percentile, linear interpolation (TV ta.percentile_linear_interpolation)."""
    length = _int(length)
    pct = float(percentage)
    src = np.asarray(src, dtype=np.float64)
    return _roll(src, length,
                 lambda w, axis=-1: np.percentile(w, pct, axis=axis))


def percentile_nearest_rank(src, length, percentage):
    """Rolling percentile, nearest-rank method (TV ta.percentile_nearest_rank)."""
    length = _int(length)
    pct = float(percentage)
    src = np.asarray(src, dtype=np.float64)
    k = min(max(int(math.ceil(pct / 100.0 * length)), 1), length) - 1

    def _pnr(win, axis=-1):
        return np.partition(win, k, axis=axis)[..., k]

    return _roll(src, length, _pnr)


def percentrank(src, length):
    """Percent of window values below the current one (TV ta.percentrank)."""
    length = _int(length)
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA)
    if length < 1 or n < length:
        return out
    if length == 1:
        out[length - 1:] = 0.0
        return out
    from numpy.lib.stride_tricks import sliding_window_view as _swv
    W = _swv(src, length)                 # row r ends at index r+length-1
    cur = W[:, -1:]
    out[length - 1:] = 100.0 * (W[:, :-1] < cur).sum(axis=1) / (length - 1)
    return out


def rci(src, length):
    """Rank Correlation Index (TV ta.rci)."""
    length = _int(length)
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA)
    if n < length:
        return out
    from numpy.lib.stride_tricks import sliding_window_view as _swv
    W = _swv(src, length)
    # Identical op sequence to the legacy per-window form (double argsort),
    # just applied along axis=1 across all windows at once.
    order = np.argsort(np.argsort(-W, axis=1), axis=1)
    price_rank = order[:, ::-1].astype(np.float64) + 1.0
    d = price_rank - (np.arange(length, dtype=np.float64) + 1.0)
    denom = length * (length * length - 1)
    res = (1.0 - 6.0 * (d * d).sum(axis=1) / denom) * 100.0
    out[length - 1:] = res
    return out


def swma(src):
    """Symmetric Weighted Moving Average, fixed 4-bar (TV ta.swma)."""
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA)
    if n < 4:
        return out
    w = np.array([1.0, 2.0, 2.0, 1.0]) / 6.0
    out[3:] = (src[3:] * w[3] + src[2:-1] * w[2]
               + src[1:-2] * w[1] + src[:-3] * w[0])
    return out


def tsi(src, short_length, long_length):
    """True Strength Index (TV ta.tsi)."""
    src = np.asarray(src, dtype=np.float64)
    m = np.diff(src, prepend=NA)
    num = ema(ema(m, long_length), short_length)
    den = ema(ema(np.abs(m), long_length), short_length)
    with np.errstate(invalid="ignore", divide="ignore"):
        out = np.where(den == 0, 0.0, 100.0 * num / den)
    out[np.isnan(num)] = NA
    return out


def wad(high, low, close):
    """Williams Accumulation/Distribution (TV ta.wad)."""
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    prev = shift(close, 1)
    trh = np.maximum(high, prev)
    trl = np.minimum(low, prev)
    ad = np.where(close > prev, close - trl,
                  np.where(close < prev, close - trh, 0.0))
    ad = np.where(np.isnan(ad), 0.0, ad)
    return np.cumsum(ad)


def wvad(open_, high, low, close, volume):
    """Williams Variable Accumulation/Distribution (TV ta.wvad)."""
    open_ = np.asarray(open_, dtype=np.float64)
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    volume = np.asarray(volume, dtype=np.float64)
    rng = high - low
    with np.errstate(invalid="ignore", divide="ignore"):
        ad = np.where(rng == 0, 0.0, (close - open_) / rng * volume)
    ad = np.where(np.isnan(ad), 0.0, ad)
    return np.cumsum(ad)


# ===========================================================================
# PyBot engine parity ports
# ---------------------------------------------------------------------------
# Exact ports of fxbot/csharp/Fx.IndicatorMath/SeriesMath.cs so the bundled
# .pine built-ins plot the SAME series FxUnifiedEngine broadcasts and Pipeline
# bakes. Column-by-column validation against the recorded .db archive lives in
# tests/test_builtin_recorded_parity.py.
# ===========================================================================


def pybot_slope(src):
    """SeriesMath.Slope5: (src[i]-src[i-2])*0.5, NaN until 3 finite bars."""
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA)
    for i in range(2, n):
        if np.isnan(src[i]) or np.isnan(src[i - 1]) or np.isnan(src[i - 2]):
            continue
        out[i] = round((src[i] - src[i - 2]) * 0.5, 5)
    return out


def pybot_tvema(src, length):
    """SeriesMath.TvEma: SMA seed over the first `length` valid values,
    NaN input forwards the prior EMA value."""
    src = np.asarray(src, dtype=np.float64)
    length = _int(length)
    n = len(src)
    out = np.full(n, NA)
    if n < length or length <= 0:
        return out
    alpha = 2.0 / (length + 1.0)
    start = -1
    for i in range(n):
        if not np.isnan(src[i]):
            start = i
            break
    if start < 0 or start + length - 1 >= n:
        return out
    window = src[start:start + length]
    valid = window[~np.isnan(window)]
    if valid.size == 0:
        return out
    out[start + length - 1] = float(valid.sum() / valid.size)
    for i in range(start + length, n):
        v = out[i - 1] if np.isnan(src[i]) else src[i]
        out[i] = alpha * v + (1.0 - alpha) * out[i - 1]
    return out


def pybot_er(src, length=10):
    """SeriesMath.Er10: |net move| / summed path over `length` bars."""
    src = np.asarray(src, dtype=np.float64)
    length = _int(length)
    n = len(src)
    out = np.full(n, NA)
    for i in range(length, n):
        if np.isnan(src[i]) or np.isnan(src[i - length]):
            continue
        path = 0.0
        ok = True
        for j in range(i - length + 1, i + 1):
            if np.isnan(src[j]) or np.isnan(src[j - 1]):
                ok = False
                break
            path += abs(src[j] - src[j - 1])
        if not ok or path <= 0:
            continue
        out[i] = abs(src[i] - src[i - length]) / path
    return out


def pybot_force_index(close, volume, period):
    """SeriesMath.ForceIndex: (close-prevClose)*volume, single-point-seeded EMA."""
    close = np.asarray(close, dtype=np.float64)
    volume = np.asarray(volume, dtype=np.float64)
    period = _int(period)
    n = len(close)
    out = np.full(n, NA)
    if n <= 1 or period <= 0:
        return out
    raw = np.full(n, NA)
    raw[0] = 0.0
    for i in range(1, n):
        if np.isnan(close[i]) or np.isnan(close[i - 1]) or np.isnan(volume[i]):
            continue
        raw[i] = (close[i] - close[i - 1]) * volume[i]
    seed = -1
    for i in range(n):
        if not np.isnan(raw[i]):
            seed = i
            break
    if seed < 0:
        return out
    k = 2.0 / (period + 1.0)
    out[seed] = raw[seed]
    for i in range(seed + 1, n):
        if np.isnan(raw[i]):
            out[i] = out[i - 1]
            continue
        out[i] = raw[i] * k + out[i - 1] * (1.0 - k)
    return out


def pybot_kama(src, er_period=10, fast=2.0, slow=5.0):
    """SeriesMath.Kama: Kaufman adaptive MA (ER 10, fast 2, slow 5 canonical)."""
    src = np.asarray(src, dtype=np.float64)
    er_period = _int(er_period)
    n = len(src)
    out = np.full(n, NA)
    if n < er_period or er_period <= 0:
        return out
    sc_fast = 2.0 / (fast + 1.0)
    sc_slow = 2.0 / (slow + 1.0)
    kama = float(np.sum(src[:er_period]) / er_period)
    out[er_period - 1] = kama
    for i in range(er_period, n):
        if np.isnan(src[i]) or np.isnan(src[i - er_period]):
            out[i] = kama
            continue
        change = abs(src[i] - src[i - er_period])
        vol = 0.0
        for j in range(i - er_period + 1, i + 1):
            vol += abs(src[j] - src[j - 1])
        er = change / vol if vol > 1e-18 else 0.0
        sc = (er * (sc_fast - sc_slow) + sc_slow) ** 2
        kama += sc * (src[i] - kama)
        out[i] = kama
    return out


def pybot_rvi(src, period=5):
    """SeriesMath.Rvi: Relative Volatility Index (Chande)."""
    src = np.asarray(src, dtype=np.float64)
    period = _int(period)
    n = len(src)
    out = np.full(n, NA)
    if n <= period or period <= 0:
        return out
    sd = np.full(n, NA)
    for i in range(period - 1, n):
        w = src[i - period + 1:i + 1]
        if np.isnan(w).any():
            continue
        mean = float(w.mean())
        sd[i] = float(np.sqrt(max(float((w * w).mean()) - mean * mean, 0.0)))
    up = np.zeros(n)
    dn = np.zeros(n)
    for i in range(1, n):
        if np.isnan(sd[i]) or np.isnan(src[i]) or np.isnan(src[i - 1]):
            continue
        if src[i] > src[i - 1]:
            up[i] = sd[i]
        elif src[i] < src[i - 1]:
            dn[i] = sd[i]
    u = rma(up, period)
    d = rma(dn, period)
    for i in range(n):
        if np.isnan(u[i]) or np.isnan(d[i]):
            continue
        den = u[i] + d[i]
        out[i] = 100.0 * u[i] / den if den > 1e-18 else 0.0
    return out


def pybot_cusum(src, lam=0.97, delta_k=0.5, h_k=4.0):
    """SeriesMath.Cusum: one-sided CUSUM on log returns with EWMA variance.
    Returns (upFlag, dnFlag, upMag, dnMag); first 100 bars NaN."""
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    up = np.full(n, NA)
    dn = np.full(n, NA)
    upm = np.full(n, NA)
    dnm = np.full(n, NA)
    warmup = 100
    if n <= warmup + 1 or lam <= 0 or lam >= 1:
        return up, dn, upm, dnm
    var = 0.0
    seeded = False
    sup = 0.0
    sdn = 0.0
    for i in range(1, n):
        if np.isnan(src[i]) or np.isnan(src[i - 1]) or src[i - 1] <= 0:
            if i >= warmup:
                up[i] = dn[i] = upm[i] = dnm[i] = 0.0
            continue
        r = float(np.log(src[i] / src[i - 1]))
        r2 = r * r
        var = lam * var + (1.0 - lam) * r2 if seeded else r2
        seeded = True
        if i < warmup:
            continue
        sig = float(np.sqrt(max(var, 1e-18)))
        sup = max(0.0, sup + r - delta_k * sig)
        sdn = max(0.0, sdn - r - delta_k * sig)
        um = sup / (h_k * sig)
        dm = sdn / (h_k * sig)
        if um >= 1.0:
            up[i] = 1.0
            sup = 0.0
        else:
            up[i] = 0.0
        if dm >= 1.0:
            dn[i] = 1.0
            sdn = 0.0
        else:
            dn[i] = 0.0
        upm[i] = round(um, 4)
        dnm[i] = round(dm, 4)
    return up, dn, upm, dnm


def pybot_choch(high, low, close):
    """SeriesMath.Choch: swing levels + change-of-character flags."""
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    n = len(close)
    sh = np.full(n, NA)
    sl = np.full(n, NA)
    bull = np.zeros(n)
    bear = np.zeros(n)
    last_high = NA
    last_low = NA
    for i in range(2, n):
        if high[i - 1] > high[i - 2] and high[i - 1] > high[i]:
            last_high = high[i - 1]
        if low[i - 1] < low[i - 2] and low[i - 1] < low[i]:
            last_low = low[i - 1]
        sh[i] = last_high
        sl[i] = last_low
        if not np.isnan(last_high) and close[i] > last_high:
            bull[i] = 1.0
        if not np.isnan(last_low) and close[i] < last_low:
            bear[i] = 1.0
    return sh, sl, bull, bear


def pybot_fractal(high, low, sides=1, fast=False, retrace_pips=2.0, pip_size=0.0001):
    """SeriesMath.WilliamsFractals / WilliamsFractalsFast (chart-overlay variant).
    Returns (up, dn, sr_up, sr_dn). up/dn carry the fractal PRICE at the pivot
    bar (NA elsewhere) so the builtin plots on the price pane; the C# kernel
    flags (.db fractal_up_1 etc.) are a separate 0/1 surface. sr_up/sr_dn are
    the running S/R levels (run extreme until the first confirmed fractal)."""
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    sides = _int(sides)
    n = len(high)
    up = np.full(n, NA)
    dn = np.full(n, NA)
    sr_up = np.full(n, NA)
    sr_dn = np.full(n, NA)
    last_up = NA
    last_dn = NA
    run_hi = -np.inf
    run_lo = np.inf
    if not fast:
        for i in range(n):
            run_hi = max(run_hi, high[i])
            run_lo = min(run_lo, low[i])
            c = i - sides
            if c >= sides:
                is_up = True
                is_dn = True
                for k in range(c - sides, c + sides + 1):
                    if k == c:
                        continue
                    if high[k] >= high[c]:
                        is_up = False
                    if low[k] <= low[c]:
                        is_dn = False
                if is_up:
                    up[c] = high[c]
                    last_up = high[c]
                if is_dn:
                    dn[c] = low[c]
                    last_dn = low[c]
            sr_up[i] = run_hi if np.isnan(last_up) else last_up
            sr_dn[i] = run_lo if np.isnan(last_dn) else last_dn
        return up, dn, sr_up, sr_dn
    retrace = retrace_pips * pip_size
    pending_up = NA
    pending_dn = NA
    pending_up_i = -1
    pending_dn_i = -1
    for i in range(n):
        run_hi = max(run_hi, high[i])
        run_lo = min(run_lo, low[i])
        if not np.isnan(pending_up) and low[i] <= pending_up - retrace:
            last_up = pending_up
            up[pending_up_i] = pending_up
            pending_up = NA
        if not np.isnan(pending_dn) and high[i] >= pending_dn + retrace:
            last_dn = pending_dn
            dn[pending_dn_i] = pending_dn
            pending_dn = NA
        if i >= sides:
            is_up = True
            is_dn = True
            for k in range(i - sides, i):
                if high[k] >= high[i]:
                    is_up = False
                if low[k] <= low[i]:
                    is_dn = False
            if is_up:
                pending_up = high[i]
                pending_up_i = i
            if is_dn:
                pending_dn = low[i]
                pending_dn_i = i
        sr_up[i] = run_hi if np.isnan(last_up) else last_up
        sr_dn[i] = run_lo if np.isnan(last_dn) else last_dn
    return up, dn, sr_up, sr_dn


def pybot_larsi(src, gamma=0.5):
    """SeriesMath.LaRsi: Ehlers Laguerre RSI (gamma 0.5 canonical, 0.35 fast)."""
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    out = np.full(n, NA)
    warmup = 30
    if n <= warmup or gamma <= 0 or gamma >= 1:
        return out
    l0 = l1 = l2 = l3 = float(src[0])
    prev_out = 50.0
    for i in range(1, n):
        if np.isnan(src[i]) or np.isnan(src[i - 1]):
            if i >= warmup:
                out[i] = prev_out
            continue
        l0a = (1.0 - gamma) * src[i] + gamma * l0
        l1a = -gamma * l0a + l0 + gamma * l1
        l2a = -gamma * l1a + l1 + gamma * l2
        l3a = -gamma * l2a + l2 + gamma * l3
        l0, l1, l2, l3 = l0a, l1a, l2a, l3a
        cu = max(0.0, l0 - l1) + max(0.0, l1 - l2) + max(0.0, l2 - l3)
        cd = max(0.0, l1 - l0) + max(0.0, l2 - l1) + max(0.0, l3 - l2)
        if i >= warmup:
            prev_out = 100.0 * cu / (cu + cd) if cu + cd > 1e-12 else prev_out
            out[i] = prev_out
    return out


def pybot_heikin_ashi(open_, high, low, close):
    """SeriesMath.HeikinAshi -> (haOpen, haClose, trend)."""
    open_ = np.asarray(open_, dtype=np.float64)
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    n = len(close)
    ho = np.full(n, NA)
    hc = np.full(n, NA)
    trend = np.full(n, NA)
    for i in range(n):
        if np.isnan(open_[i]) or np.isnan(high[i]) or np.isnan(low[i]) or np.isnan(close[i]):
            continue
        hc[i] = (open_[i] + high[i] + low[i] + close[i]) / 4.0
        ho[i] = ((open_[i] + close[i]) / 2.0
                 if i == 0 or np.isnan(ho[i - 1])
                 else (ho[i - 1] + hc[i - 1]) / 2.0)
        trend[i] = 1.0 if hc[i] > ho[i] else -1.0
    return ho, hc, trend


def pybot_supersmoother(src, cutoff=20):
    """SeriesMath.SuperSmoother (2-pole, seeds at bars 0/1)."""
    src = np.asarray(src, dtype=np.float64)
    cutoff = _int(cutoff)
    n = len(src)
    out = np.full(n, NA)
    if n == 0:
        return out
    a1 = math.exp(-1.414 * math.pi / cutoff)
    b1 = 2.0 * a1 * math.cos(1.414 * math.pi / cutoff)
    c2 = b1
    c3 = -a1 * a1
    c1 = 1.0 - c2 - c3
    out[0] = src[0]
    if n > 1:
        out[1] = src[1]
    for i in range(2, n):
        if np.isnan(src[i]) or np.isnan(src[i - 1]):
            out[i] = out[i - 1]
            continue
        out[i] = c1 * (src[i] + src[i - 1]) * 0.5 + c2 * out[i - 1] + c3 * out[i - 2]
    return out


def pybot_reflex(src, length=20):
    """SeriesMath.Reflex (Ehlers TASC 2020): curvature in recursive-RMS units."""
    src = np.asarray(src, dtype=np.float64)
    length = _int(length)
    n = len(src)
    out = np.full(n, NA)
    if length < 2 or n < length + 51:
        return out
    filt = pybot_supersmoother(src, length)
    ms = NA
    for i in range(length + 50, n):
        if np.isnan(filt[i]):
            continue
        slope = (filt[i - length] - filt[i]) / length
        s = 0.0
        ok = True
        for k in range(1, length + 1):
            if np.isnan(filt[i - k]):
                ok = False
                break
            s += (filt[i] + k * slope) - filt[i - k]
        if not ok:
            continue
        s /= length
        ms = s * s if np.isnan(ms) else 0.04 * s * s + 0.96 * ms
        out[i] = s / math.sqrt(ms) if ms > 1e-12 else 0.0
    return out


def pybot_trendflex(src, length=20):
    """SeriesMath.Trendflex: Reflex without the slope term."""
    src = np.asarray(src, dtype=np.float64)
    length = _int(length)
    n = len(src)
    out = np.full(n, NA)
    if length < 2 or n < length + 51:
        return out
    filt = pybot_supersmoother(src, length)
    ms = NA
    for i in range(length + 50, n):
        if np.isnan(filt[i]):
            continue
        s = 0.0
        ok = True
        for k in range(1, length + 1):
            if np.isnan(filt[i - k]):
                ok = False
                break
            s += filt[i] - filt[i - k]
        if not ok:
            continue
        s /= length
        ms = s * s if np.isnan(ms) else 0.04 * s * s + 0.96 * ms
        out[i] = s / math.sqrt(ms) if ms > 1e-12 else 0.0
    return out


def pybot_inline_wma(src, period):
    """InlineWma (zero warmup, rolling weights) — canonical engine variant."""
    src = np.asarray(src, dtype=np.float64)
    period = _int(period)
    n = len(src)
    out = np.zeros(n)
    if period < 1 or n < period:
        return out
    denom = period * (period + 1) / 2.0
    weighted = 0.0
    plain = 0.0
    for j in range(period):
        plain += src[j]
        weighted += src[j] * (j + 1)
    out[period - 1] = weighted / denom
    for i in range(period, n):
        x_old = src[i - period]
        x_new = src[i]
        weighted = weighted - plain + period * x_new
        plain = plain - x_old + x_new
        out[i] = weighted / denom
    return out


def pybot_inline_hma(src, period):
    """InlineHma (round-half-away half/sqrt periods, zero warmup)."""
    src = np.asarray(src, dtype=np.float64)
    period = _int(period)
    half_p = max(int(math.floor(period / 2.0 + 0.5)), 1)
    sqrt_p = max(int(math.floor(math.sqrt(period) + 0.5)), 1)
    half = pybot_inline_wma(src, half_p)
    full = pybot_inline_wma(src, period)
    return pybot_inline_wma(2.0 * half - full, sqrt_p)


def pybot_diff_hma(src, a=3, b=8):
    """InlineHma(a) - InlineHma(b) (diff_hma_a_b canonical)."""
    return pybot_inline_hma(src, a) - pybot_inline_hma(src, b)


def pybot_velocity_acceleration(src, lookback=3, ema_length=7):
    """SeriesMath.VelocityAcceleration -> (velocity, acceleration), *10000."""
    src = np.asarray(src, dtype=np.float64)
    lookback = _int(lookback)
    ema_length = _int(ema_length)
    n = len(src)
    vel_sum = np.full(n, NA)
    acc_sum = np.full(n, NA)
    for i in range(lookback, n):
        vsum = 0.0
        for j in range(1, lookback + 1):
            vsum += (src[i] - src[i - j]) / j
        vel_sum[i] = vsum / lookback
    for i in range(lookback * 2, n):
        asum = 0.0
        for j in range(1, lookback + 1):
            if not np.isnan(vel_sum[i]) and not np.isnan(vel_sum[i - j]):
                asum += (vel_sum[i] - vel_sum[i - j]) / j
        acc_sum[i] = asum / lookback
    vel_ema = pybot_tvema(vel_sum, ema_length)
    velocity = np.where(np.isnan(vel_ema), NA, vel_ema * 10000.0)
    acceleration = np.where(np.isnan(acc_sum), NA, acc_sum * 10000.0)
    return velocity, acceleration


def pybot_swing_fibonacci(high, low, close):
    """SeriesMath.SwingFibonacci -> (FIB_382, FIB_500, FIB_618, FIB_786)."""
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    n = len(close)
    f382 = np.full(n, NA)
    f500 = np.full(n, NA)
    f618 = np.full(n, NA)
    f786 = np.full(n, NA)
    hi_p = NA
    lo_p = NA
    for i in range(2, n):
        if not (np.isnan(high[i - 1]) or np.isnan(high[i - 2]) or np.isnan(high[i])):
            if high[i - 1] > high[i - 2] and high[i - 1] > high[i]:
                hi_p = high[i - 1]
        if not (np.isnan(low[i - 1]) or np.isnan(low[i - 2]) or np.isnan(low[i])):
            if low[i - 1] < low[i - 2] and low[i - 1] < low[i]:
                lo_p = low[i - 1]
        if not np.isnan(hi_p) and not np.isnan(lo_p):
            rng = hi_p - lo_p
            if rng > 1e-10:
                f382[i] = hi_p - 0.382 * rng
                f500[i] = hi_p - 0.500 * rng
                f618[i] = hi_p - 0.618 * rng
                f786[i] = hi_p - 0.786 * rng
    return f382, f500, f618, f786


def pybot_chandelier(high, low, close, k=3.0, atr_len=14, norm_win=240, hh_len=22):
    """ChandelierIndicator.Compute -> (longStop, shortStop, distPips, breachUp, breachDn)."""
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    atr_len = _int(atr_len)
    norm_win = _int(norm_win)
    hh_len = _int(hh_len)
    n = len(close)
    ls_arr = np.full(n, NA)
    ss_arr = np.full(n, NA)
    dist_arr = np.full(n, NA)
    up_arr = np.full(n, NA)
    dn_arr = np.full(n, NA)
    if n < atr_len + 2 or norm_win < hh_len:
        return ls_arr, ss_arr, dist_arr, up_arr, dn_arr
    atr_vals = atr(high, low, close, atr_len)
    ls = NA
    ss = NA
    for i in range(n):
        if np.isnan(atr_vals[i]) or close[i] <= 0:
            if i >= atr_len + 1:
                up_arr[i] = 1.0 if (not np.isnan(ls) and ls > 0 and close[i] < ls) else 0.0
                dn_arr[i] = 1.0 if (not np.isnan(ss) and ss > 0 and close[i] > ss) else 0.0
            continue
        pip_scale = 10000.0 if close[i] < 50 else 100.0
        window = atr_vals[max(0, i - norm_win + 1):i + 1]
        finite = window[~np.isnan(window)]
        if finite.size < atr_len + 1:
            if i >= atr_len + 1:
                up_arr[i] = 0.0
                dn_arr[i] = 0.0
            continue
        med = float(np.median(finite))
        if med <= 1e-12:
            if i >= atr_len + 1:
                up_arr[i] = 0.0
                dn_arr[i] = 0.0
            continue
        norm_ratio = max(atr_vals[i] / med, 0.25)
        dist = k * atr_vals[i] / norm_ratio
        hh = float(np.nanmax(high[max(0, i - hh_len + 1):i + 1]))
        ll = float(np.nanmin(low[max(0, i - hh_len + 1):i + 1]))
        ls_raw = hh - dist
        ss_raw = ll + dist
        ls = ls_raw if np.isnan(ls) else max(ls, ls_raw)
        ss = ss_raw if np.isnan(ss) else min(ss, ss_raw)
        ls_arr[i] = ls
        ss_arr[i] = ss
        dist_arr[i] = dist * pip_scale
        up_arr[i] = 1.0 if close[i] < ls else 0.0
        dn_arr[i] = 1.0 if close[i] > ss else 0.0
    return ls_arr, ss_arr, dist_arr, up_arr, dn_arr


def pybot_chop(high, low, close, period=9):
    """ChopIndicator.Chop: 100*log10(sumTR/range)/log10(period)."""
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    period = _int(period)
    n = len(close)
    out = np.full(n, NA)
    tr = np.full(n, NA)
    for i in range(1, n):
        hl = high[i] - low[i]
        hc = abs(high[i] - close[i - 1])
        lc = abs(low[i] - close[i - 1])
        tr[i] = max(hl, hc, lc)
    for i in range(period, n):
        w_tr = tr[i - period + 1:i + 1]
        w_h = high[i - period + 1:i + 1]
        w_l = low[i - period + 1:i + 1]
        sum_tr = float(np.nansum(w_tr)) if np.isfinite(w_tr).any() else 0.0
        rng = float(np.nanmax(w_h) - np.nanmin(w_l))
        if rng <= 0 or sum_tr <= 0:
            out[i] = 0.0
            continue
        out[i] = 100.0 * math.log10(sum_tr / rng) / math.log10(period)
    return out


def pybot_rsisma(src, period=6):
    """RsiSmaIndicator: TvRsi -> strict 3-point SMA -> Slope5.
    Returns (rsiSMA, slope_rsiSMA)."""
    src = np.asarray(src, dtype=np.float64)
    r = rsi(src, period)
    n = len(src)
    sma3 = np.full(n, NA)
    for i in range(2, n):
        w = r[i - 2:i + 1]
        if np.isnan(w).any():
            continue
        sma3[i] = float(w.mean())
    return sma3, pybot_slope(sma3)


def pybot_tvzlema(src, length):
    """SeriesMath.TvZlema: de-lag then TvEma."""
    src = np.asarray(src, dtype=np.float64)
    length = _int(length)
    n = len(src)
    if n < length or length <= 0:
        return np.full(n, NA)
    lag = (length - 1) // 2
    delagged = np.empty(n, dtype=np.float64)
    for i in range(n):
        if i >= lag and not np.isnan(src[i]) and not np.isnan(src[i - lag]):
            delagged[i] = 2.0 * src[i] - src[i - lag]
        else:
            delagged[i] = src[i]
    return pybot_tvema(delagged, length)


def pybot_zl_velocity_acceleration(src, lookback=6, ema_length=9):
    """SeriesMath.ZlVelocityAcceleration -> (velocity, acceleration), *10000."""
    src = np.asarray(src, dtype=np.float64)
    lookback = _int(lookback)
    ema_length = _int(ema_length)
    n = len(src)
    vel_sum = np.full(n, NA)
    acc_sum = np.full(n, NA)
    for i in range(lookback, n):
        vsum = 0.0
        for j in range(1, lookback + 1):
            vsum += (src[i] - src[i - j]) / j
        vel_sum[i] = vsum / lookback
    for i in range(lookback * 2, n):
        asum = 0.0
        for j in range(1, lookback + 1):
            if not np.isnan(vel_sum[i]) and not np.isnan(vel_sum[i - j]):
                asum += (vel_sum[i] - vel_sum[i - j]) / j
        acc_sum[i] = asum / lookback
    vel_zl = pybot_tvzlema(vel_sum, ema_length)
    acc_zl = pybot_tvzlema(acc_sum, ema_length)
    velocity = np.where(np.isnan(vel_zl), NA, vel_zl * 10000.0)
    acceleration = np.where(np.isnan(acc_zl), NA, acc_zl * 10000.0)
    return velocity, acceleration


def pybot_mama_fama(src, fast_limit=0.5, slow_limit=0.05):
    """SeriesMath.MamaFama (Ehlers Hilbert MAMA/FAMA) -> (mama, fama)."""
    src = np.asarray(src, dtype=np.float64)
    n = len(src)
    mama = np.full(n, NA)
    fama = np.full(n, NA)
    if n < 7:
        return mama, fama
    smooth = np.zeros(n)
    detrender = np.zeros(n)
    i1 = np.zeros(n)
    q1 = np.zeros(n)
    ji = np.zeros(n)
    jq = np.zeros(n)
    i2 = np.zeros(n)
    q2 = np.zeros(n)
    re = np.zeros(n)
    im = np.zeros(n)
    period = np.zeros(n)
    smooth_period = np.zeros(n)
    phase = np.zeros(n)
    for i in range(6, n):
        if np.isnan(src[i]):
            continue
        smooth[i] = (4 * src[i] + 3 * src[i - 1] + 2 * src[i - 2] + src[i - 3]) / 10.0
        adj = 0.075 * period[i - 1] + 0.54
        detrender[i] = (0.0962 * smooth[i] + 0.5769 * smooth[i - 2]
                        - 0.5769 * smooth[i - 4] - 0.0962 * smooth[i - 6]) * adj
        q1[i] = (0.0962 * detrender[i] + 0.5769 * detrender[i - 2]
                 - 0.5769 * detrender[i - 4] - 0.0962 * detrender[i - 6]) * adj
        i1[i] = detrender[i - 3]
        ji[i] = (0.0962 * i1[i] + 0.5769 * i1[i - 2]
                 - 0.5769 * i1[i - 4] - 0.0962 * i1[i - 6]) * adj
        jq[i] = (0.0962 * q1[i] + 0.5769 * q1[i - 2]
                 - 0.5769 * q1[i - 4] - 0.0962 * q1[i - 6]) * adj
        i2[i] = i1[i] - jq[i]
        q2[i] = q1[i] + ji[i]
        i2[i] = 0.2 * i2[i] + 0.8 * i2[i - 1]
        q2[i] = 0.2 * q2[i] + 0.8 * q2[i - 1]
        re[i] = i2[i] * i2[i - 1] + q2[i] * q2[i - 1]
        im[i] = i2[i] * q2[i - 1] - q2[i] * i2[i - 1]
        re[i] = 0.2 * re[i] + 0.8 * re[i - 1]
        im[i] = 0.2 * im[i] + 0.8 * im[i - 1]
        if im[i] != 0 and re[i] != 0:
            period[i] = 360.0 / (math.atan(im[i] / re[i]) * 180.0 / math.pi)
        if period[i] > 1.5 * period[i - 1]:
            period[i] = 1.5 * period[i - 1]
        if period[i] < 0.67 * period[i - 1]:
            period[i] = 0.67 * period[i - 1]
        if period[i] < 6:
            period[i] = 6
        if period[i] > 50:
            period[i] = 50
        period[i] = 0.2 * period[i] + 0.8 * period[i - 1]
        smooth_period[i] = 0.33 * period[i] + 0.67 * smooth_period[i - 1]
        if i1[i] != 0:
            phase[i] = math.atan(q1[i] / i1[i]) * 180.0 / math.pi
        delta_phase = max(1.0, phase[i - 1] - phase[i])
        alpha = min(max(fast_limit / delta_phase, slow_limit), fast_limit)
        prev_m = src[i] if np.isnan(mama[i - 1]) else mama[i - 1]
        prev_f = src[i] if np.isnan(fama[i - 1]) else fama[i - 1]
        mama[i] = alpha * src[i] + (1 - alpha) * prev_m
        fama[i] = 0.5 * alpha * mama[i] + (1 - 0.5 * alpha) * prev_f
    return mama, fama


def pybot_apex_cadence(open_, high, low, close, er, zl_vel, zl_acc, atr_vals, wick_sign=1):
    """SeriesMath.ApexCadence: exhaustion score in [0,1] from ER drop, wick share,
    dead velocity and counter-acceleration. `wick_sign` +1 = upper-wick (short side)."""
    open_ = np.asarray(open_, dtype=np.float64)
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    er = np.asarray(er, dtype=np.float64)
    zl_vel = np.asarray(zl_vel, dtype=np.float64)
    zl_acc = np.asarray(zl_acc, dtype=np.float64)
    atr_vals = np.asarray(atr_vals, dtype=np.float64)
    n = len(close)
    out = np.full(n, NA)
    for i in range(12, n):
        er_max = 0.0
        for k in range(i - 11, i + 1):
            if np.isfinite(er[k]) and er[k] > er_max:
                er_max = er[k]
        er_now = er[i] if np.isfinite(er[i]) else 0.0
        er_drop = max(0.0, er_max - er_now) / max(er_max, 0.10)
        wick_sum = 0.0
        wick_n = 0
        for k in range(i - 4, i + 1):
            rng = high[k] - low[k]
            if rng <= 0:
                continue
            wick = (high[k] - max(open_[k], close[k])) if wick_sign > 0 \
                else (min(open_[k], close[k]) - low[k])
            wick_sum += wick / rng
            wick_n += 1
        wick_avg = wick_sum / wick_n if wick_n > 0 else 0.0
        vel_dead = 1.0 if (np.isfinite(zl_vel[i]) and np.isfinite(atr_vals[i])
                           and abs(zl_vel[i]) < 0.15 * atr_vals[i]) else 0.0
        acc_against = 1.0 if (np.isfinite(zl_acc[i]) and wick_sign * zl_acc[i] < 0) else 0.0
        v = 0.35 * er_drop + 0.25 * wick_avg + 0.20 * vel_dead + 0.20 * acc_against
        out[i] = min(max(v, 0.0), 1.0)
    return out


def _kte_wma(values, period):
    """KteWma: NaN inputs count as 0; NaN until the first full window."""
    n = len(values)
    out = np.full(n, NA)
    if period <= 0:
        return out
    total = period * (period + 1) / 2.0
    for i in range(period - 1, n):
        s = 0.0
        for j in range(period):
            v = values[i - period + 1 + j]
            s += (0.0 if np.isnan(v) else v) * (j + 1)
        out[i] = s / total
    return out


def _kte_hma(values, period):
    """KteHma: half = period//2, sqrt = round(sqrt(period)) (min 2)."""
    half = max(1, period // 2)
    sqrtp = max(2, int(round(math.sqrt(period))))
    wh = _kte_wma(values, half)
    wf = _kte_wma(values, period)
    hull = np.full(len(values), NA)
    for i in range(len(values)):
        if not np.isnan(wh[i]) and not np.isnan(wf[i]):
            hull[i] = 2.0 * wh[i] - wf[i]
    return _kte_wma(hull, sqrtp)


def _kte_round(v, digits):
    return NA if np.isnan(v) else round(float(v), digits)


def pybot_kte(close, high, low, volume, mintick=0.00001,
              lookback=24, smoothing=8, friction=0.7, div_lookback=5):
    """SeriesMath.Kte -> dict of the 26 KTE columns + 10 slope_ columns."""
    close = np.asarray(close, dtype=np.float64)
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    volume = np.asarray(volume, dtype=np.float64)
    n = len(close)
    cols = {c: np.full(n, NA) for c in KTE_COLUMNS}
    cols.update({("slope_" + c): np.full(n, NA) for c in KTE_SLOPE_COLUMNS})
    if n < smoothing + 2:
        return cols

    mass = np.maximum(volume, 1.0)
    pct = np.zeros(n)
    for i in range(1, n):
        pct[i] = (close[i] - close[i - 1]) / mintick

    velocity = _kte_hma(pct, smoothing)

    ke = np.zeros(n)
    abs_ke = np.zeros(n)
    for i in range(n):
        if np.isnan(velocity[i]):
            continue
        ke[i] = 0.5 * mass[i] * velocity[i] * velocity[i] * (1.0 if velocity[i] > 0 else (-1.0 if velocity[i] < 0 else 0.0))
        abs_ke[i] = abs(ke[i])

    evwma = np.zeros(n)
    alpha = 2.0 / (lookback + 1)
    evwma[0] = abs_ke[0]
    for i in range(1, n):
        evwma[i] = alpha * abs_ke[i] + (1.0 - alpha) * evwma[i - 1]

    ke_change = np.zeros(n)
    for i in range(1, n):
        ke_change[i] = abs_ke[i] - abs_ke[i - 1]
    smoothed_drain = _kte_hma(ke_change, smoothing)
    drain = np.array([0.0 if np.isnan(x) else x for x in smoothed_drain])

    drain_change = np.zeros(n)
    for i in range(1, n):
        drain_change[i] = drain[i] - drain[i - 1]
    smoothed_accel = _kte_hma(drain_change, smoothing)
    accel = np.array([0.0 if np.isnan(x) else x for x in smoothed_accel])

    pp_ticks = np.zeros(n + 1)
    pp_abs_ke = np.zeros(n + 1)
    pp_ke_change = np.zeros(n + 1)
    pp_mv = np.zeros(n + 1)
    pp_abs_mv = np.zeros(n + 1)
    for i in range(n):
        mv = mass[i] * (0.0 if np.isnan(velocity[i]) else velocity[i])
        pp_ticks[i + 1] = pp_ticks[i] + abs(pct[i])
        pp_abs_ke[i + 1] = pp_abs_ke[i] + abs_ke[i]
        pp_ke_change[i + 1] = pp_ke_change[i] + ke_change[i]
        pp_mv[i + 1] = pp_mv[i] + mv
        pp_abs_mv[i + 1] = pp_abs_mv[i] + abs(mv)

    pivot_high = np.zeros(n, dtype=bool)
    pivot_low = np.zeros(n, dtype=bool)
    for p in range(div_lookback, n - div_lookback):
        is_high = True
        is_low = True
        for j in range(1, div_lookback + 1):
            if high[p] <= high[p - j] or high[p] <= high[p + j]:
                is_high = False
            if low[p] >= low[p - j] or low[p] >= low[p + j]:
                is_low = False
            if not is_high and not is_low:
                break
        pivot_high[p] = is_high
        pivot_low[p] = is_low

    out = {c: np.zeros(n) for c in KTE_COLUMNS}
    raw = {c: np.zeros(n) for c in KTE_SLOPE_COLUMNS}

    anchor = 0
    trend_peak = abs_ke[0]
    trend_peak_idx = 0
    ph1p = ph1k = ph2p = ph2k = NA
    pl1p = pl1k = pl2p = pl2k = NA
    macro_window = lookback * 2

    for i in range(n):
        if i > 0:
            vc = 0.0 if np.isnan(velocity[i]) else velocity[i]
            vp = 0.0 if np.isnan(velocity[i - 1]) else velocity[i - 1]
            svc = 1 if vc > 0 else (-1 if vc < 0 else 0)
            svp = 1 if vp > 0 else (-1 if vp < 0 else 0)
            if svc != svp and svc != 0:
                anchor = i
                trend_peak = abs_ke[i]
                trend_peak_idx = i
            elif abs_ke[i] >= trend_peak:
                trend_peak = abs_ke[i]
                trend_peak_idx = i

        last_velocity = 0.0 if np.isnan(velocity[i]) else velocity[i]
        last_abs_ke = abs_ke[i]
        last_ke = ke[i]
        baseline = evwma[i] * friction
        is_trending = last_abs_ke > baseline
        ke_ratio = last_abs_ke / baseline if baseline > 0 else 0.0
        last_drain = drain[i]
        is_exhausting = is_trending and last_drain < 0

        predicted = 0.0
        if is_exhausting:
            dist = last_abs_ke - baseline
            rate_abs = abs(last_drain)
            safe_drain = 0.00001 if rate_abs == 0 else rate_abs
            predicted = round(min(dist / safe_drain, 20.0))

        drain_rate = (last_drain / last_abs_ke) * 100.0 if last_abs_ke > 0 else 0.0

        bs_start = max(0, i - lookback + 1)
        peak_ke = -np.inf
        peak_idx = i
        for j in range(bs_start, i + 1):
            if abs_ke[j] >= peak_ke:
                peak_ke = abs_ke[j]
                peak_idx = j
        bars_since_peak = float(i - peak_idx)

        pv = i - div_lookback
        if 0 <= pv < n:
            if pivot_high[pv]:
                ph2p, ph2k = ph1p, ph1k
                ph1p, ph1k = high[pv], abs_ke[pv]
            if pivot_low[pv]:
                pl2p, pl2k = pl1p, pl1k
                pl1p, pl1k = low[pv], abs_ke[pv]
        bearish = 1.0 if (not np.isnan(ph2p) and ph1p > ph2p and ph1k < ph2k) else 0.0
        bullish = 1.0 if (not np.isnan(pl2p) and pl1p < pl2p and pl1k > pl2k) else 0.0

        trend_bars = float(i - anchor)
        trend_ratio = last_abs_ke / trend_peak if trend_peak > 0 else 0.0
        trend_drain = 0.0
        if trend_peak_idx < i:
            trend_drain = (pp_ke_change[i + 1] - pp_ke_change[trend_peak_idx + 1]) / (i - trend_peak_idx)
        trend_exhausting = trend_bars >= smoothing and trend_ratio < 1.0 and trend_drain < 0

        last_momentum = mass[i] * last_velocity
        v_prev = velocity[i - 1] if (i >= 1 and not np.isnan(velocity[i - 1])) else 0.0
        last_force = mass[i] * (last_velocity - v_prev)

        trend_energy = pp_abs_ke[i + 1] - pp_abs_ke[anchor]
        trend_eff = (pp_ticks[i + 1] - pp_ticks[anchor]) / trend_energy if trend_energy > 0 else 0.0
        bl_start = max(0, i - lookback + 1)
        bl_energy = pp_abs_ke[i + 1] - pp_abs_ke[bl_start]
        base_eff = (pp_ticks[i + 1] - pp_ticks[bl_start]) / bl_energy if bl_energy > 0 else 0.0
        eff_ratio = trend_eff / base_eff if base_eff > 0 else 1.0

        macro_start = max(0, i - macro_window + 1)
        cum_mom = pp_mv[i + 1] - pp_mv[macro_start]
        abs_cum = pp_abs_mv[i + 1] - pp_abs_mv[macro_start]
        cum_ratio = cum_mom / abs_cum if abs_cum > 0 else 0.0

        safe = max(baseline, 1.0)
        raw["velocity"][i] = last_velocity
        raw["ke"][i] = last_ke
        raw["baseline"][i] = baseline
        raw["momentum"][i] = last_momentum
        raw["force"][i] = last_force
        raw["ke_drain"][i] = last_drain
        raw["drain_rate"][i] = drain_rate
        raw["ke_accel"][i] = accel[i]
        raw["efficiency"][i] = trend_eff
        raw["eff_ratio"][i] = eff_ratio

        out["velocity"][i] = _kte_round(last_velocity, 5)
        out["ke"][i] = _kte_round(math.tanh(last_ke / safe) * 100.0, 2)
        out["abs_ke"][i] = _kte_round(math.tanh(last_abs_ke / safe) * 100.0, 2)
        out["baseline"][i] = _kte_round(baseline, 2)
        out["ke_ratio"][i] = _kte_round(ke_ratio, 4)
        out["ke_drain"][i] = _kte_round(math.tanh(last_drain / safe) * 100.0, 2)
        out["ke_accel"][i] = _kte_round(math.tanh(accel[i] / (safe * 0.1)) * 100.0, 2)
        out["drain_rate"][i] = _kte_round(min(max(drain_rate, -100.0), 100.0), 2)
        out["bars_since_peak"][i] = bars_since_peak
        out["is_trending"][i] = 1.0 if is_trending else 0.0
        out["is_exhausting"][i] = 1.0 if is_exhausting else 0.0
        out["pred_bars"][i] = _kte_round(predicted, 0)
        out["bearish_div"][i] = bearish
        out["bullish_div"][i] = bullish
        out["trend_bars"][i] = trend_bars
        out["trend_ke"][i] = _kte_round(math.tanh(last_abs_ke / safe) * 100.0, 2)
        out["trend_peak"][i] = _kte_round(math.tanh(trend_peak / safe) * 100.0, 2)
        out["trend_ratio"][i] = _kte_round(trend_ratio, 4)
        out["trend_drain"][i] = _kte_round(math.tanh(trend_drain / safe) * 100.0, 2)
        out["trend_exhausting"][i] = 1.0 if trend_exhausting else 0.0
        out["momentum"][i] = _kte_round(math.tanh(last_momentum / safe) * 100.0, 2)
        out["force"][i] = _kte_round(math.tanh(last_force / (safe * 0.2)) * 100.0, 2)
        out["efficiency"][i] = _kte_round(trend_eff, 6)
        out["eff_ratio"][i] = _kte_round(eff_ratio, 4)
        out["cum_momentum"][i] = _kte_round(cum_ratio * 100.0, 2)
        out["cum_momentum_ratio"][i] = _kte_round(cum_ratio, 4)

    for c in KTE_COLUMNS:
        cols[c] = out[c]
    for c in KTE_SLOPE_COLUMNS:
        src = raw[c]
        digits = KTE_SLOPE_DIGITS[c]
        s = np.full(n, NA)
        for i in range(2, n):
            s[i] = _kte_round((src[i] - src[i - 2]) / 2.0, digits)
        cols["slope_" + c] = s
    return cols


KTE_COLUMNS = [
    "velocity", "ke", "abs_ke", "baseline", "ke_ratio", "ke_drain", "ke_accel",
    "drain_rate", "bars_since_peak", "is_trending", "is_exhausting", "pred_bars",
    "bearish_div", "bullish_div",
    "trend_bars", "trend_ke", "trend_peak", "trend_ratio", "trend_drain", "trend_exhausting",
    "momentum", "force", "efficiency", "eff_ratio",
    "cum_momentum", "cum_momentum_ratio",
]

KTE_SLOPE_COLUMNS = [
    "velocity", "ke", "baseline", "momentum", "force",
    "ke_drain", "drain_rate", "ke_accel", "efficiency", "eff_ratio",
]

KTE_SLOPE_DIGITS = {
    "velocity": 5, "ke": 2, "baseline": 2, "momentum": 2, "force": 2,
    "ke_drain": 4, "drain_rate": 2, "ke_accel": 4, "efficiency": 6, "eff_ratio": 4,
}


def pybot_kte_plot(close, high, low, volume, mintick=0.00001,
                   lookback=24, smoothing=8, friction=0.7, div_lookback=5):
    """Tuple wrapper so a Pine script can plot several KTE columns at once
    (the interpreter only fans out tuple returns)."""
    d = pybot_kte(close, high, low, volume, mintick, lookback, smoothing, friction, div_lookback)
    return (d["velocity"], d["ke"], d["ke_ratio"], d["drain_rate"],
            d["is_trending"], d["is_exhausting"], d["pred_bars"],
            d["trend_ratio"], d["eff_ratio"], d["cum_momentum_ratio"])


def _msm_session_start_ms(ms):
    """UTC ms of the most recent 5PM America/New_York boundary at-or-before `ms`."""
    from datetime import datetime, timedelta, timezone
    from zoneinfo import ZoneInfo

    tz = ZoneInfo("America/New_York")
    est = datetime.fromtimestamp(ms / 1000.0, tz=timezone.utc).astimezone(tz)
    boundary = est.replace(hour=17, minute=0, second=0, microsecond=0)
    if est < boundary:
        boundary = boundary - timedelta(days=1)
    return int(boundary.timestamp() * 1000)


def _msm_add_or_reinforce(zones, top, bottom, max_per_side=50):
    for z in zones:
        if z["top"] >= bottom and z["bottom"] <= top:
            z["top"] = max(z["top"], top)
            z["bottom"] = min(z["bottom"], bottom)
            z["strength"] += 1
            return
    zones.append({"top": top, "bottom": bottom, "strength": 1.0})
    if len(zones) > max_per_side:
        weakest = 0
        for i in range(1, len(zones)):
            if zones[i]["strength"] < zones[weakest]["strength"]:
                weakest = i
        zones.pop(weakest)


def _msm_update_strength(zones, open_, close, high, low, idx):
    body_top = max(open_[idx], close[idx])
    body_bottom = min(open_[idx], close[idx])
    hi = high[idx]
    lo = low[idx]
    for z in zones:
        if hi < z["bottom"] or lo > z["top"]:
            continue
        if body_top >= z["bottom"] and body_bottom <= z["top"]:
            continue
        z["strength"] += 1


def _msm_nearest(zones, price, above):
    best = None
    for z in zones:
        mid = (z["top"] + z["bottom"]) / 2.0
        if above:
            if z["bottom"] <= price:
                continue
            if best is None or mid - price < (best["top"] + best["bottom"]) / 2.0 - price:
                best = z
        else:
            if z["top"] >= price:
                continue
            if best is None or mid > (best["top"] + best["bottom"]) / 2.0:
                best = z
    return best


def pybot_msm(open_, high, low, close, times, lookback=20, max_per_side=50, pip_mult=10000.0):
    """MsmIndicator.Compute -> the 25 MSM columns (fractal zones + daily pivots + band strengths).

    `times` is the bar time series; seconds or milliseconds are both accepted."""
    open_ = np.asarray(open_, dtype=np.float64)
    high = np.asarray(high, dtype=np.float64)
    low = np.asarray(low, dtype=np.float64)
    close = np.asarray(close, dtype=np.float64)
    t = np.asarray(times, dtype=np.float64)
    n = len(close)
    cols = {c: np.full(n, NA) for c in MSM_COLUMNS}
    if n < lookback * 2 + 1:
        return cols
    scale = 1000.0 if np.nanmax(t) < 1e11 else 1.0

    resistance = []
    support = []
    pivots = [NA] * 7
    pivot_valid = False
    cur_session = NA

    for i in range(n):
        sess = _msm_session_start_ms(float(t[i]) * scale)
        if np.isnan(cur_session):
            cur_session = sess
        elif sess != cur_session:
            # floor pivots over the completed session [cur_session, sess)
            hi = -np.inf
            lo = np.inf
            op = NA
            cl = NA
            any_bar = False
            for k in range(i - 1, -1, -1):
                tk = float(t[k]) * scale
                if tk >= sess:
                    continue
                if tk < cur_session:
                    break
                if not any_bar:
                    cl = close[k]
                    op = open_[k]
                else:
                    op = open_[k]
                if high[k] > hi:
                    hi = high[k]
                if low[k] < lo:
                    lo = low[k]
                any_bar = True
            if any_bar:
                pp = (hi + lo + cl) / 3.0
                pivots = [pp, 2 * pp - lo, pp + (hi - lo), hi + 2 * (pp - lo),
                          2 * pp - hi, pp - (hi - lo), lo - 2 * (hi - pp)]
                pivot_valid = True
            cur_session = sess

        p = i - lookback
        if p >= lookback:
            ph = high[p]
            pl = low[p]
            swing_high = True
            swing_low = True
            for j in range(p - lookback, min(p + lookback, i) + 1):
                if j == p:
                    continue
                if high[j] >= ph:
                    swing_high = False
                if low[j] <= pl:
                    swing_low = False
                if not swing_high and not swing_low:
                    break
            if swing_high:
                _msm_add_or_reinforce(resistance, ph, max(open_[p], close[p]), max_per_side)
            if swing_low:
                _msm_add_or_reinforce(support, min(open_[p], close[p]), pl, max_per_side)
            _msm_update_strength(resistance, open_, close, high, low, p)
            _msm_update_strength(support, open_, close, high, low, p)

        c_i = close[i]
        rz = _msm_nearest(resistance, c_i, True)
        sz = _msm_nearest(support, c_i, False)

        if rz is None:
            cols["MSM_zone_r_top"][i] = 0.0
            cols["MSM_zone_r_bottom"][i] = 0.0
            cols["MSM_zone_r_strength"][i] = 0.0
            cols["MSM_zone_r_dist_pips"][i] = 999.0
        else:
            cols["MSM_zone_r_top"][i] = rz["top"]
            cols["MSM_zone_r_bottom"][i] = rz["bottom"]
            cols["MSM_zone_r_strength"][i] = rz["strength"]
            cols["MSM_zone_r_dist_pips"][i] = round(((rz["top"] + rz["bottom"]) / 2.0 - c_i) * pip_mult, 2)

        if sz is None:
            cols["MSM_zone_s_top"][i] = 0.0
            cols["MSM_zone_s_bottom"][i] = 0.0
            cols["MSM_zone_s_strength"][i] = 0.0
            cols["MSM_zone_s_dist_pips"][i] = 999.0
        else:
            cols["MSM_zone_s_top"][i] = sz["top"]
            cols["MSM_zone_s_bottom"][i] = sz["bottom"]
            cols["MSM_zone_s_strength"][i] = sz["strength"]
            cols["MSM_zone_s_dist_pips"][i] = round((c_i - (sz["top"] + sz["bottom"]) / 2.0) * pip_mult, 2)

        cols["MSM_zone_count_resistance"][i] = float(len(resistance))
        cols["MSM_zone_count_support"][i] = float(len(support))
        cols["MSM_zone_count_total"][i] = float(len(resistance) + len(support))

        cols["MSM_pivot"][i] = pivots[0]
        cols["MSM_pivot_r1"][i] = pivots[1]
        cols["MSM_pivot_r2"][i] = pivots[2]
        cols["MSM_pivot_r3"][i] = pivots[3]
        cols["MSM_pivot_s1"][i] = pivots[4]
        cols["MSM_pivot_s2"][i] = pivots[5]
        cols["MSM_pivot_s3"][i] = pivots[6]
        cols["MSM_pivot_valid"][i] = 1.0 if pivot_valid else 0.0

        # Nearest structural pivot band around price: ceiling = closest structural
        # level above close, floor = closest structural level below close across
        # the 7 daily floor pivots (when pivot_valid) PLUS active fractal
        # resistance/support zone boundaries (rz.top/bottom, sz.top/bottom).
        # Strengths: DSR/Pine floor tiers (PP=8, R1/S1=7, R2/S2=6, R3/S3=5) or
        # fractal zone touch count (rz/sz["strength"]); 0.0 when NaN.
        zone_top = NA
        zone_bottom = NA
        top_strength = 0.0
        bottom_strength = 0.0

        def _offer_cand(v: float, s: float) -> None:
            nonlocal zone_top, zone_bottom, top_strength, bottom_strength
            if not np.isfinite(v) or v <= 0.0:
                return
            if v > c_i:
                if np.isnan(zone_top) or v < zone_top - 1e-12:
                    zone_top = v
                    top_strength = s
                elif abs(v - zone_top) <= 1e-12 and s > top_strength:
                    top_strength = s
            elif v < c_i:
                if np.isnan(zone_bottom) or v > zone_bottom + 1e-12:
                    zone_bottom = v
                    bottom_strength = s
                elif abs(v - zone_bottom) <= 1e-12 and s > bottom_strength:
                    bottom_strength = s

        if pivot_valid:
            for r_idx, v in enumerate(pivots):
                _offer_cand(float(v), _MSM_PIVOT_TIER_STRENGTHS[r_idx])
        for z in resistance:
            r_str = float(z["strength"])
            _offer_cand(float(z["top"]), r_str)
            _offer_cand(float(z["bottom"]), r_str)
        for z in support:
            s_str = float(z["strength"])
            _offer_cand(float(z["top"]), s_str)
            _offer_cand(float(z["bottom"]), s_str)

        cols["MSM_pivot_top"][i] = zone_top
        cols["MSM_pivot_bottom"][i] = zone_bottom
        cols["MSM_pivot_top_dist_pips"][i] = (
            999.0 if np.isnan(zone_top) else round((zone_top - c_i) * pip_mult, 2))
        cols["MSM_pivot_bottom_dist_pips"][i] = (
            999.0 if np.isnan(zone_bottom) else round((c_i - zone_bottom) * pip_mult, 2))
        cols["MSM_pivot_top_strength"][i] = top_strength
        cols["MSM_pivot_bottom_strength"][i] = bottom_strength
    return cols


_MSM_PIVOT_TIER_STRENGTHS = (8.0, 7.0, 6.0, 5.0, 7.0, 6.0, 5.0)

MSM_COLUMNS = [
    "MSM_pivot", "MSM_pivot_r1", "MSM_pivot_r2", "MSM_pivot_r3",
    "MSM_pivot_s1", "MSM_pivot_s2", "MSM_pivot_s3", "MSM_pivot_valid",
    "MSM_zone_r_top", "MSM_zone_r_bottom", "MSM_zone_r_strength", "MSM_zone_r_dist_pips",
    "MSM_zone_s_top", "MSM_zone_s_bottom", "MSM_zone_s_strength", "MSM_zone_s_dist_pips",
    "MSM_zone_count_resistance", "MSM_zone_count_support", "MSM_zone_count_total",
    "MSM_pivot_top", "MSM_pivot_bottom",
    "MSM_pivot_top_dist_pips", "MSM_pivot_bottom_dist_pips",
    "MSM_pivot_top_strength", "MSM_pivot_bottom_strength",
]


def pybot_msm_plot(open_, high, low, close, times, lookback=20):
    """Tuple wrapper for plotting the MSM family (interpreter fans out tuples only).

    Returns the PRICE-LEVEL columns only, in price units, so the built-in can
    overlay them on the price pane. Strength / distance / count / pivot_valid
    are diagnostics with different units and stay recorded-only.
    """
    d = pybot_msm(open_, high, low, close, times, lookback)

    def _price(a):
        # 0.0 is the engine's "no zone" placeholder (C# `rz?.Top ?? 0.0`).
        # Plotting it would drag the price scale to zero, so treat it as NA.
        a = np.asarray(a, dtype=np.float64)
        return np.where(a == 0.0, np.nan, a)

    return (_price(d["MSM_zone_r_top"]), _price(d["MSM_zone_r_bottom"]),
            _price(d["MSM_zone_s_top"]), _price(d["MSM_zone_s_bottom"]),
            d["MSM_pivot"], d["MSM_pivot_r1"], d["MSM_pivot_r2"], d["MSM_pivot_r3"],
            d["MSM_pivot_s1"], d["MSM_pivot_s2"], d["MSM_pivot_s3"],
            d["MSM_pivot_top"], d["MSM_pivot_bottom"])
