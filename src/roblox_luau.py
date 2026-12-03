"""Luau text that the Developer page hands out: the bridge script that goes in the game, and the scanner that lists what a game contains."""

BRIDGE = r'''--[[
  REX BRIDGE  -  links this Roblox game to the Rex Discord bot.
  Put this in a Script inside ServerScriptService (a normal Script, not a LocalScript) and turn on
  Game Settings > Security > "Allow HTTP Requests".
  Never put the key anywhere a player can read it (no LocalScripts, no ReplicatedStorage).
]]
local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local URL = "__URL__"
local KEY = "__KEY__"
local DEFAULT_STAT = "__STAT__"     -- the leaderstats value that counts as money (change it to match your game)
local POLL_SECONDS = __POLL__

local Rex = { Handlers = {} }
local Handlers = Rex.Handlers

----------------------------------------------------------------- helpers
local function findPlayer(who)
	if who == nil or who == "" then return nil end
	local id = tonumber(who)
	local low = string.lower(tostring(who))
	for _, pl in ipairs(Players:GetPlayers()) do
		if (id and pl.UserId == id) or string.lower(pl.Name) == low then return pl end
	end
	return nil
end

local function needPlayer(a)
	local pl = findPlayer(a.player)
	if not pl then error("player_not_here") end
	return pl
end

local function statOf(pl, name)
	local ls = pl:FindFirstChild("leaderstats")
	local s = ls and ls:FindFirstChild(name)
	if not s or not (s:IsA("IntValue") or s:IsA("NumberValue")) then error("no_stat:" .. tostring(name)) end
	return s
end

local function post(path, body)
	local ok, res = pcall(function()
		return HttpService:RequestAsync({
			Url = URL .. path, Method = "POST",
			Headers = { ["Content-Type"] = "application/json", ["X-Rex-Key"] = KEY },
			Body = HttpService:JSONEncode(body),
		})
	end)
	if not ok then return nil, tostring(res) end
	local data = nil
	pcall(function() data = HttpService:JSONDecode(res.Body) end)
	return data, (not res.Success) and (res.StatusCode .. " " .. tostring(res.StatusMessage)) or nil, res.StatusCode
end

----------------------------------------------------------------- built-in actions
Handlers.ping = function()
	return { place = game.Name, players = #Players:GetPlayers(), placeId = game.PlaceId }
end

Handlers.list_players = function()
	local out = {}
	for _, pl in ipairs(Players:GetPlayers()) do table.insert(out, pl.Name .. " (" .. pl.UserId .. ")") end
	return { players = out }
end

Handlers.get_stats = function(a)
	local pl = needPlayer(a)
	local out = {}
	local ls = pl:FindFirstChild("leaderstats")
	if ls then
		for _, v in ipairs(ls:GetChildren()) do
			if v:IsA("ValueBase") then out[v.Name] = v.Value end
		end
	end
	return { player = pl.Name, userId = pl.UserId, stats = out }
end

Handlers.add_stat = function(a)
	local pl = needPlayer(a)
	local s = statOf(pl, a.stat or DEFAULT_STAT)
	local amount = math.floor(tonumber(a.amount) or 0)
	if amount == 0 then error("bad_amount") end
	s.Value = math.max(0, s.Value + amount)
	return { player = pl.Name, stat = s.Name, value = s.Value }
end

Handlers.set_stat = function(a)
	local pl = needPlayer(a)
	local s = statOf(pl, a.stat or DEFAULT_STAT)
	local amount = tonumber(a.amount)
	if amount == nil then error("bad_amount") end
	s.Value = math.max(0, math.floor(amount))
	return { player = pl.Name, stat = s.Name, value = s.Value }
end

Handlers.kick_player = function(a)
	local pl = needPlayer(a)
	pl:Kick(tostring(a.reason or "Removed by a moderator through Rex."))
	return { kicked = pl.Name }
end

-- Notices: the bridge makes a RemoteEvent called RexNotice in ReplicatedStorage. Add the small LocalScript from the Rex Game page to show it on screen.
local noticeEvent = ReplicatedStorage:FindFirstChild("RexNotice")
if not noticeEvent then
	noticeEvent = Instance.new("RemoteEvent")
	noticeEvent.Name = "RexNotice"
	noticeEvent.Parent = ReplicatedStorage
end

Handlers.player_info = function(a)
	local pl = needPlayer(a)
	local out = { name = pl.Name, display = pl.DisplayName, userId = pl.UserId, accountAgeDays = pl.AccountAge, team = pl.Team and pl.Team.Name or "none" }
	local hum = pl.Character and pl.Character:FindFirstChildOfClass("Humanoid")
	if hum then out.health = math.floor(hum.Health); out.maxHealth = math.floor(hum.MaxHealth) end
	local root = pl.Character and pl.Character:FindFirstChild("HumanoidRootPart")
	if root then out.position = string.format("%d, %d, %d", root.Position.X, root.Position.Y, root.Position.Z) end
	local ls = pl:FindFirstChild("leaderstats")
	if ls then
		out.stats = {}
		for _, v in ipairs(ls:GetChildren()) do if v:IsA("ValueBase") then out.stats[v.Name] = v.Value end end
	end
	return out
end

Handlers.teleport_to = function(a)
	local pl = needPlayer(a)
	local dest = findPlayer(a.to)
	if not dest then error("player_not_here") end
	local r1 = pl.Character and pl.Character:FindFirstChild("HumanoidRootPart")
	local r2 = dest.Character and dest.Character:FindFirstChild("HumanoidRootPart")
	if not r1 or not r2 then error("no_character") end
	r1.CFrame = r2.CFrame * CFrame.new(0, 0, 4)
	return { moved = pl.Name, to = dest.Name }
end

Handlers.message_player = function(a)
	local pl = needPlayer(a)
	noticeEvent:FireClient(pl, tostring(a.message or ""):sub(1, 200))
	return { sent = pl.Name }
end

Handlers.announce = function(a)
	noticeEvent:FireAllClients(tostring(a.message or ""):sub(1, 200))
	return { players = #Players:GetPlayers() }
end

Handlers.kick_all = function(a)
	local n = 0
	for _, pl in ipairs(Players:GetPlayers()) do pl:Kick(tostring(a.reason or "The server was cleared by a moderator.")); n += 1 end
	return { kicked = n }
end

Handlers.shutdown_server = function(a)
	local reason = tostring(a.reason or "This server was shut down by a moderator.")
	task.delay(3, function()
		for _, pl in ipairs(Players:GetPlayers()) do pl:Kick(reason) end
		task.wait(1)
		if not game:GetService("RunService"):IsStudio() then game:Shutdown() end
	end)
	return { shuttingDown = true }
end

Handlers.set_time = function(a)
	local t = math.clamp(tonumber(a.hour) or 12, 0, 24)
	game:GetService("Lighting").ClockTime = t
	return { hour = t }
end

Handlers.set_gravity = function(a)
	local g = math.clamp(tonumber(a.amount) or 196.2, 0, 1000)
	workspace.Gravity = g
	return { gravity = g }
end

Handlers.give_all_stat = function(a)
	local amount = math.floor(tonumber(a.amount) or 0)
	if amount == 0 then error("bad_amount") end
	local n = 0
	for _, pl in ipairs(Players:GetPlayers()) do
		local s = statOf(pl, a.stat or DEFAULT_STAT)
		s.Value = math.max(0, s.Value + amount)
		n += 1
	end
	return { players = n, amount = amount }
end

Handlers.server_info = function()
	return { jobId = game.JobId, players = #Players:GetPlayers(), maxPlayers = Players.MaxPlayers, uptimeSeconds = math.floor(time()), placeVersion = game.PlaceVersion, studio = game:GetService("RunService"):IsStudio() }
end

----------------------------------------------------------------- custom actions (made on the Rex Developer page)
-- REX:CUSTOM:BEGIN
__CUSTOM__
-- REX:CUSTOM:END

----------------------------------------------------------------- send things to Discord:  Rex.event("round_won", { player = player, coins = 50 })
function Rex.event(name, info)
	task.spawn(function()
		local body = { event = tostring(name), data = {} }
		if typeof(info) == "table" then
			for k, v in pairs(info) do
				if typeof(v) == "Instance" and v:IsA("Player") then
					body.player = v.UserId
					body.data.player = v.Name
				elseif type(v) == "string" or type(v) == "number" or type(v) == "boolean" then
					body.data[tostring(k)] = v
				end
			end
		end
		post("/event", body)
	end)
end
_G.Rex = Rex

----------------------------------------------------------------- Robux the game earns (reported to Rex so the control room can show it)
-- Only sales this script sees while a server is running are counted, and the number is the price before Roblox's cut.
local MarketplaceService = game:GetService("MarketplaceService")
local function reportSale(userId, assetId, kind)
	local ok, info = pcall(function() return MarketplaceService:GetProductInfo(assetId, kind) end)
	if not ok or type(info) ~= "table" then return end
	local price = tonumber(info.PriceInRobux) or 0
	if price <= 0 then return end
	Rex.event("purchase", { robux = price, item = tostring(info.Name or ""):sub(1, 60), kind = (kind == Enum.InfoType.GamePass) and "gamepass" or "product", player = Players:GetPlayerByUserId(userId) })
end
pcall(function()
	MarketplaceService.PromptGamePassPurchaseFinished:Connect(function(player, id, purchased) if purchased then reportSale(player.UserId, id, Enum.InfoType.GamePass) end end)
	MarketplaceService.PromptProductPurchaseFinished:Connect(function(userId, id, purchased) if purchased then reportSale(userId, id, Enum.InfoType.Product) end end)
end)

----------------------------------------------------------------- the loop
local wait = POLL_SECONDS
task.spawn(function()
	while true do
		local list = {}
		for _, pl in ipairs(Players:GetPlayers()) do table.insert(list, { pl.UserId, pl.Name }) end
		local data, err, status = post("/poll", { place = game.Name, placeId = game.PlaceId, jobId = game.JobId, players = list, v = 3,
			info = { max = Players.MaxPlayers, up = math.floor(time()), ver = game.PlaceVersion, studio = game:GetService("RunService"):IsStudio() } })
		if data and data.ok then
			wait = tonumber(data.interval) or POLL_SECONDS
			for _, act in ipairs(data.actions or {}) do
				task.spawn(function()
					local fn = Handlers[act.a]
					local ok, res
					if fn then ok, res = pcall(fn, act.args or {}) else ok, res = false, "unknown_action" end
					if ok then
						post("/result", { id = act.id, ok = true, data = res })
					else
						post("/result", { id = act.id, ok = false, error = tostring(res):gsub("^.-:%d+: ", "") })
					end
				end)
			end
		else
			if status == 401 or status == 403 then
				warn("[Rex] " .. tostring((data and data.message) or err or "Rex refused the key. Check the key and that the server has Ultra."))
				wait = 30
			elseif err then
				warn("[Rex] Could not reach Rex: " .. tostring(err))
				wait = 20
			end
		end
		task.wait(math.max(2, wait))
	end
end)
print("[Rex] Bridge started.")
'''

SCANNER = r'''--[[
  REX GAME SCANNER  -  read-only. Paste this into the Studio COMMAND BAR (View > Command Bar) and press Enter.
  It lists what your game contains (names only, no secrets) so Rex's AI, or the Rex team, can write actions for it.
  Copy everything it prints between the two ===== lines and paste it on the Rex Developer page.
]]
local HttpService = game:GetService("HttpService")
local out = { scanner = 1, game = game.Name, placeId = game.PlaceId }

local function walk(inst, depth, maxDepth, list, path)
	for _, c in ipairs(inst:GetChildren()) do
		local p = path .. "/" .. c.Name
		table.insert(list, c.ClassName .. " " .. p)
		if #list > 220 then return end
		if depth < maxDepth then walk(c, depth + 1, maxDepth, list, p) end
	end
end

local function section(name, inst, depth)
	local l = {}
	pcall(function() walk(inst, 1, depth, l, "") end)
	out[name] = l
end

section("ServerScriptService", game:GetService("ServerScriptService"), 2)
section("ReplicatedStorage", game:GetService("ReplicatedStorage"), 3)
section("ServerStorage", game:GetService("ServerStorage"), 2)
section("StarterPlayerScripts", game:GetService("StarterPlayer"), 3)
section("StarterGui", game:GetService("StarterGui"), 2)

local remotes, stores, leaders, attrs = {}, {}, {}, {}
for _, d in ipairs(game:GetDescendants()) do
	if d:IsA("RemoteEvent") or d:IsA("RemoteFunction") or d:IsA("BindableEvent") then table.insert(remotes, d.ClassName .. " " .. d:GetFullName()) end
	if d:IsA("LuaSourceContainer") then
		local ok, src = pcall(function() return d.Source end)
		if ok and type(src) == "string" then
			for name in string.gmatch(src, 'GetDataStore%(%s*["\']([^"\']+)["\']') do stores[name] = true end
			for name in string.gmatch(src, 'Instance%.new%(%s*["\']IntValue["\']') do end
			for nm in string.gmatch(src, '[Ll]eaderstats[^\n]-%.Name%s*=%s*["\']([^"\']+)["\']') do leaders[nm] = true end
			for nm in string.gmatch(src, 'SetAttribute%(%s*["\']([^"\']+)["\']') do attrs[nm] = true end
		end
	end
	if #remotes > 120 then break end
end
out.remotes = remotes
local function keys(t) local r = {} for k in pairs(t) do table.insert(r, k) end table.sort(r) return r end
out.dataStoreNames = keys(stores)
out.leaderstatNames = keys(leaders)
out.attributeNames = keys(attrs)
print("===== REX SCAN START =====")
print(HttpService:JSONEncode(out))
print("===== REX SCAN END =====")
'''
