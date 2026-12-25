-- 釣りの収入が他のジョブを超えないか、上の段階の道具ほど得かを、config の値から計算して確かめる
-- 抽選の重みは本番と同じ Fishing.gradeWeight を使う
local LIMIT = 48000        -- 1時間の手取りの上限（円）。ホットドッグ販売（約4.8万円）より下に置く
local PRICE_LIMIT = 300000 -- 1匹の値段は、これより安くする（円）

local pass, fail = 0, 0
local function ok(cond, msg)
  if cond then pass = pass + 1 else fail = fail + 1; print('NG: ' .. msg) end
end

function vec3(x, y, z) return { x = x, y = y, z = z } end
function vec4(x, y, z, w) return { x = x, y = y, z = z, w = w } end
for _, name in ipairs({ 'config.lua', 'shared.lua' }) do
  assert(load((SOURCES[name]:gsub('`[%w_]+`', '0')), '@' .. name))()
end

-- 1回にかかる時間（秒）。待ち時間の平均 ＋ 投げる・巻く・結果を見せる時間
local waitAvg = (Config.WaitMs.min + Config.WaitMs.max) / 2000
local NORMAL = { over = 12, wait = 1, success = 0.9, night = false }
local BEST = { over = 11, wait = 1, success = 1, night = true } -- 夜・一番釣れやすい天候・全部成功
for _, m in pairs(Config.Weather.waitMultiplier) do BEST.wait = math.min(BEST.wait, m) end

local function gradePrice(grade, habitat)
  local pool, sum = Fishing.fishPool(grade, habitat), 0
  for _, f in ipairs(pool) do sum = sum + (f.price.min + f.price.max) / 2 end
  return #pool > 0 and sum / #pool or 0, #pool
end

-- 1時間の手取り（餌代を引く）
local function income(level, rod, bait, habitat, c)
  local total, value = 0, 0
  for _, key in ipairs(Config.GradeOrder) do
    local price, n = gradePrice(key, habitat)
    if n > 0 then
      local w = Fishing.gradeWeight(key, level, c.night, rod, bait)
      total, value = total + w, value + w * price
    end
  end
  local casts = 3600 / (waitAvg * c.wait + c.over)
  return casts * (value / total * c.success - bait.price)
end

local function bigShare(level, rod, bait)
  local big, total = 0, 0
  for _, key in ipairs(Config.GradeOrder) do
    local w = Fishing.gradeWeight(key, level, false, rod, bait)
    total = total + w
    if Fishing.GradeRank[key] >= 3 then big = big + w end
  end
  return big / total
end

local function topTier(list, level)
  local t = 1
  for i, tool in ipairs(list) do if level >= tool.level then t = i end end
  return t
end

-- ===== 値段の上限 =====
for _, f in ipairs(Config.Fish) do
  ok(f.price.min > 0 and f.price.min <= f.price.max and f.price.max < PRICE_LIMIT, '値段が30万円未満 ' .. f.item)
end

-- ===== 1時間の手取り =====
local show = { [1] = true, [5] = true, [10] = true, [18] = true, [25] = true, [30] = true }
local worst = 0
for level = 1, Config.Level.max do
  local rt, bt = topTier(Config.Rods, level), topTier(Config.Baits, level)
  for _, habitat in ipairs({ 'sea', 'fresh' }) do
    -- 使える竿と餌の組み合わせを全部見る
    for r = 1, rt do
      for b = 1, bt do
        local best = income(level, Config.Rods[r], Config.Baits[b], habitat, BEST)
        worst = math.max(worst, best)
        ok(best < LIMIT, ('Lv%d %s 竿%d 餌%d が上限を超える（%d円）'):format(level, habitat, r, b, math.floor(best)))
        local here = income(level, Config.Rods[r], Config.Baits[b], habitat, NORMAL)
        if r > 1 then
          ok(here > income(level, Config.Rods[r - 1], Config.Baits[b], habitat, NORMAL), ('Lv%d %s 竿%d が下の竿より損'):format(level, habitat, r))
        end
        if b > 1 then
          ok(here > income(level, Config.Rods[r], Config.Baits[b - 1], habitat, NORMAL), ('Lv%d %s 竿%d 餌%d が下の餌より損'):format(level, habitat, r, b))
        end
      end
    end
  end
  if show[level] then
    local rod, bait = Config.Rods[rt], Config.Baits[bt]
    print(('Lv%-2d 道具%d段目: ふつう 海%d 淡水%d / 一番いい条件 海%d 淡水%d / 初期の道具のまま 海%d（円/時） レア以上 %.1f%% → %.1f%%'):format(level, rt,
      math.floor(income(level, rod, bait, 'sea', NORMAL)), math.floor(income(level, rod, bait, 'fresh', NORMAL)),
      math.floor(income(level, rod, bait, 'sea', BEST)), math.floor(income(level, rod, bait, 'fresh', BEST)),
      math.floor(income(level, Config.Rods[1], Config.Baits[1], 'sea', NORMAL)),
      bigShare(level, Config.Rods[1], Config.Baits[1]) * 100, bigShare(level, rod, bait) * 100))
  end
end
print(('一番稼げる条件での最大: %d円/時（上限 %d円）'):format(math.floor(worst), LIMIT))

-- ===== 段階 =====
for _, list in ipairs({ Config.Rods, Config.Baits }) do
  ok(list[1].level == 1, '最初の道具はレベル1から使える')
  for i = 2, #list do
    ok(list[i].level > list[i - 1].level and list[i].price > list[i - 1].price, '上の段階ほどレベルと値段が高い ' .. list[i].item)
    for _, key in ipairs({ 'uncommon', 'rare', 'epic', 'legendary' }) do
      ok((list[i].bonus[key] or 1) > (list[i - 1].bonus[key] or 1), ('上の段階ほど %s が釣れやすい %s'):format(key, list[i].item))
    end
  end
end

-- ===== 魚の一覧 =====
local seen = {}
for _, f in ipairs(Config.Fish) do
  ok(not seen[f.item] and Config.Grades[f.grade] and (f.habitat == 'sea' or f.habitat == 'fresh' or f.habitat == 'any'), '魚の設定 ' .. f.item)
  seen[f.item] = true
end
for _, habitat in ipairs({ 'sea', 'fresh' }) do
  for _, key in ipairs(Config.GradeOrder) do
    ok(#Fishing.fishPool(key, habitat) > 0, ('%s に %s の魚がいる'):format(habitat, key))
  end
end

print(('結果: %d 件成功 / %d 件失敗'):format(pass, fail))
if fail > 0 then error('テスト失敗') end
