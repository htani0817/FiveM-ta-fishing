-- client / server 共通の関数
Fishing = {}

-- 魚のアイテム名 → 設定
Fishing.FishByItem = {}
for _, fish in ipairs(Config.Fish) do
    -- 値段は上限を超えない
    fish.price.max = math.min(fish.price.max, Config.Market.priceCap)
    fish.price.min = math.min(fish.price.min, fish.price.max)
    Fishing.FishByItem[fish.item] = fish
end

-- 道具のアイテム名 → 設定
Fishing.RodByItem, Fishing.BaitByItem = {}, {}
for _, rod in ipairs(Config.Rods) do Fishing.RodByItem[rod.item] = rod end
for _, bait in ipairs(Config.Baits) do Fishing.BaitByItem[bait.item] = bait end

-- グレード名 → 順番（1 = コモン … 5 = レジェンド）
Fishing.GradeRank = {}
for i, key in ipairs(Config.GradeOrder) do
    Fishing.GradeRank[key] = i
end

-- 累計経験値から、レベル・そのレベルで貯めた経験値・次に要る経験値を出す
function Fishing.levelFromExp(exp)
    local level = 1
    local rest = math.max(0, math.floor(tonumber(exp) or 0))
    while level < Config.Level.max do
        local need = Config.Level.need(level)
        if rest < need then
            return level, rest, need
        end
        rest = rest - need
        level = level + 1
    end
    return level, 0, 0
end

-- 抽選でのグレードの重み。レベル・夜・竿・餌で変わる
function Fishing.gradeWeight(key, level, night, rod, bait)
    local g = Config.Grades[key]
    if level < (g.minLevel or 1) then return 0 end
    local w = g.weight * (1 + (g.perLevel or 0) * (level - 1))
    if night then w = w * (Config.NightBonus[key] or 1) end
    if rod then w = w * (rod.bonus[key] or 1) end
    if bait then w = w * (bait.bonus[key] or 1) end
    return w
end

-- 水辺とグレードごとの魚。投げるたびに全種類を調べ直さないよう、読み込み時に1回だけ分けておく
local Pools = { sea = {}, fresh = {} }
for habitat, pools in pairs(Pools) do
    for _, key in ipairs(Config.GradeOrder) do pools[key] = {} end
    for _, fish in ipairs(Config.Fish) do
        if fish.habitat == 'any' or fish.habitat == habitat then
            table.insert(pools[fish.grade], fish)
        end
    end
end

-- その水辺で釣れる、そのグレードの魚（使い回す表なので、呼んだ側で書き換えない）
function Fishing.fishPool(grade, habitat)
    return Pools[habitat][grade]
end

-- 1,234,567 のような3桁区切り
function Fishing.comma(n)
    local s = tostring(math.floor(tonumber(n) or 0))
    local sign, digits = s:match('^(-?)(%d+)$')
    if not digits then return s end
    return sign .. digits:reverse():gsub('(%d%d%d)', '%1,'):reverse():gsub('^,', '')
end

function Fishing.debug(...)
    if Config.Debug then
        print('[ta-fishing]', ...)
    end
end
