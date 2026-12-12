import "CoreLibs/object"
import "CoreLibs/sprites"

local gfx = playdate.graphics
local sprites = gfx.sprite
local function equal(actual, expected)
    if type(actual) == "number" and type(expected) == "number" and math.abs(actual - expected) < 0.0001 then return end
    assert(actual == expected, "expected " .. tostring(expected) .. ", got " .. tostring(actual))
end

local namespace = {}
class("Counter", {value=0}, namespace).extends()
function namespace.Counter:init(value) self.value = value end
local counter = namespace.Counter(3)
equal(counter:isa(Object), true)
equal(counter.value, 3)

class("Mover").extends(sprites)
function Mover:init()
    Mover.super.init(self)
    self:setBounds(0, 0, 10, 10)
    self:setCollideRect(0, 0, 10, 10)
    self:add()
end

local mover = Mover()
equal(mover:isa(Mover), true)
equal(mover:isa(sprites), true)
local wall = sprites.addEmptyCollisionSprite(20, -50, 2, 100)
local function check(response, expectedX, expectedY)
    mover.collisionResponse = response
    local x, y, hits, count = mover:checkCollisions(35, 15)
    equal(x, expectedX)
    equal(y, expectedY)
    equal(count, 1)
    equal(hits[1].other, wall)
    equal(hits[1].normal.x, -1)
    equal(hits[1].move.x, 10)
    equal(hits[1].move.y, 10/3)
    equal(hits[1].normal:magnitude(), 1)
    equal(hits[1].touch:distanceToPoint(playdate.geometry.point.new(15,5+10/3)), 0)
    equal(hits[1].otherRect:isEqual(wall:getBoundsRect()), true)
    equal(mover.x, 5)
end
check("freeze", 15, 5 + 10/3)
check("overlap", 35, 15)
check("slide", 15, 15)
check("bounce", -5, 15)

-- A movement ending flush only makes contact on the next inward step.
local _, _, _, edgeCount = mover:checkCollisions(15, 5)
equal(edgeCount, 0)
mover:moveTo(20, 5)
mover.collisionResponse = "slide"
local sx,sy,initial = mover:checkCollisions(30, 8)
equal(sx, 15)
equal(sy, 8)
equal(initial[1].overlaps, true)
equal(initial[1].touch.y, 3.5)
mover:moveTo(5, 5)

-- Cross a pickup, slide along a wall, then meet the floor in one update.
local pickup = sprites.addEmptyCollisionSprite(12,0,2,30)
local floor = sprites.addEmptyCollisionSprite(0,30,50,5)
mover.collisionResponse = function(_, other)
    if other == pickup then return "overlap" end
    return "slide"
end
local cx,cy,chain,n = mover:checkCollisions(45,45)
equal(cx, 15)
equal(cy, 25)
equal(n, 3)
equal(chain[1].other, pickup)
equal(chain[2].other, wall)
equal(chain[3].other, floor)
pickup:remove()
floor:remove()

mover:setCollidesWithGroups({2})
wall:setGroups({3})
local _, _, _, count = mover:checkCollisions(100, 5)
equal(count, 0)
wall:setGroups({2})
mover.collisionResponse = "slide"
local x, y = mover:moveWithCollisions(100, 5)
equal(x, 15)
equal(y, 5)
equal(mover.x, 15)
-- Starting flush with a wall must permit movement parallel to or away from it.
mover:moveWithCollisions(15, 20)
mover:moveWithCollisions(5, 20)
equal(mover.x, 5)
equal(mover.y, 20)
wall:remove()
mover:remove()

local tiles = gfx.imagetable.new(2)
tiles:setImage(1,gfx.image.new(4,3,gfx.kColorBlack))
tiles:setImage(2,gfx.image.new(4,3,gfx.kColorWhite))
local map = gfx.tilemap.new()
map:setImageTable(tiles)
map:setTiles({1,1,2,1,1,0},3)
local rects = map:getCollisionRects({2})
equal(#rects,1)
equal(rects[1]:isEqual(playdate.geometry.rect.new(0,0,2,2)),true)
local walls = sprites.addWallSprites(map,{2},60,10)
local line = playdate.geometry.point.new(80,13)..playdate.geometry.point.new(40,13)
local info,nHits = sprites.querySpriteInfoAlongLine(line)
equal(nHits,1)
equal(info[1].entryPoint.x,68)
equal(info[1].exitPoint.x,60)
equal(info[1].ti1,.3)
equal(sprites.querySpritesAlongLine(60,12,60,12)[1],walls[1])
equal(#sprites.querySpritesAlongLine(59,12,59,12),0)
equal(sprites.querySpritesAtPoint(info[1].exitPoint)[1],walls[1])
equal(sprites.querySpritesInRect(rects[1]:offsetBy(60,10))[1],walls[1])
walls[1]:remove()

local terrain = sprites.new()
terrain:setTilemap(map)
terrain:setCenter(0,0)
terrain:moveTo(60,10)
terrain:add()
local scaled = sprites.new(tiles[1])
scaled:setRotation(90,2,1)
equal(scaled.width,3)
equal(scaled.height,8)
scaled:setCenter(0,0)
scaled:moveTo(85,10)
scaled:add()

-- The white foreground should cover the middle of the black square.
sprites.setBackgroundDrawingCallback(function()
    gfx.setColor(gfx.kColorBlack)
    gfx.fillRect(4,4,4,4)
end)
local back = sprites.new(gfx.image.new(20, 20, gfx.kColorBlack))
back:moveTo(30, 30)
back:setZIndex(-1)
back:add()
local front = sprites.new()
front:setBounds(26, 26, 8, 8)
front.draw = function()
    gfx.setColor(gfx.kColorWhite)
    gfx.fillRect(0, 0, 8, 8)
end
front:add()
local draws=0
local marker=sprites.new()
marker:setBounds(100,10,5,5)
marker.draw=function()
    draws=draws+1
    gfx.setColor(gfx.kColorBlack)
    gfx.fillRect(0,0,5,5)
end
marker:add()
sprites.update()
sprites.update()
equal(draws,1)
sprites.addDirtyRect(101,12,1,1)
sprites.update()
equal(draws,2)
marker:moveBy(10,0)
map:setTileAtPosition(1,1,2)
sprites.update()
equal(draws,3)
function playdate.update() sprites.update() end
