-- A factory for benchmarks, built when the mod is added to a game (a new map made with it): COLS x ROWS cells of
-- infinity chest -> fast inserter -> assembling machine 2 (iron gear wheels) -> fast inserter -> infinity chest (that
-- empties), each with a small pole, all powered by one electric energy interface.
local COLS, ROWS = 60, 60
local W, H = 7, 4

local function working()
  local n = 0
  for _, a in pairs(game.surfaces[1].find_entities_filtered{name = "assembling-machine-2"}) do
    if a.status == defines.entity_status.working then n = n + 1 end
  end
  return n
end

script.on_init(function()
  local s = game.surfaces[1]
  local f = game.forces.player
  game.map_settings.pollution.enabled = false
  game.map_settings.enemy_expansion.enabled = false
  local x1, y1 = COLS * W + 8, ROWS * H + 8
  s.request_to_generate_chunks({x1 / 2, y1 / 2}, math.ceil(math.max(x1, y1) / 64) + 2)
  s.force_generate_chunk_requests()
  local tiles = {}
  for x = -8, x1 do for y = -8, y1 do tiles[#tiles + 1] = {name = "refined-concrete", position = {x, y}} end end
  s.set_tiles(tiles)
  for _, e in pairs(s.find_entities_filtered{area = {{-8, -8}, {x1, y1}}}) do
    if e.valid and e.type ~= "character" then e.destroy() end
  end
  local eei = s.create_entity{name = "electric-energy-interface", position = {-3, 0}, force = f}
  eei.electric_buffer_size = 1e12
  eei.power_production = 1e10
  s.create_entity{name = "small-electric-pole", position = {-1, 1}, force = f}
  for c = 0, COLS - 1 do
    for r = 0, ROWS - 1 do
      local x, y = c * W, r * H
      local src = s.create_entity{name = "infinity-chest", position = {x, y}, force = f}
      src.set_infinity_container_filter(1, {name = "iron-plate", count = 100, mode = "exactly", index = 1})
      s.create_entity{name = "fast-inserter", position = {x + 1, y}, direction = defines.direction.west, force = f}
      local a = s.create_entity{name = "assembling-machine-2", position = {x + 3, y}, force = f}
      a.set_recipe("iron-gear-wheel")
      s.create_entity{name = "fast-inserter", position = {x + 5, y}, direction = defines.direction.west, force = f}
      local out = s.create_entity{name = "infinity-chest", position = {x + 6, y}, force = f}
      out.remove_unfiltered_items = true
      s.create_entity{name = "small-electric-pole", position = {x + 3, y + 2}, force = f}
    end
  end
  log("bc-stress: built " .. COLS * ROWS .. " cells")
end)

script.on_nth_tick(3000, function()
  log("bc-stress: " .. working() .. " of " .. COLS * ROWS .. " assembling machines working")
end)

