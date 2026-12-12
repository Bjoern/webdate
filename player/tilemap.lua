local Tilemap = {}
Tilemap.__index = Tilemap
function Tilemap.new()
    return setmetatable({tiles={},width=0,height=0,revision=0},Tilemap)
end
function Tilemap:setImageTable(images)
    self.images = images
    self.revision = self.revision+1
end
function Tilemap:getTileSize()
    local first = self.images and self.images:getImage(1)
    if first then return first:getSize() end
    return 0,0
end
function Tilemap:getSize() return self.width,self.height end
function Tilemap:getPixelSize()
    local w,h = self:getTileSize()
    return self.width*w,self.height*h
end
function Tilemap:setSize(w,h)
    assert(w >= 0 and h >= 0 and math.tointeger(w) and math.tointeger(h),"Invalid tilemap size")
    local tiles = {}
    for y=1,h do
        for x=1,w do tiles[#tiles+1] = self:getTileAtPosition(x,y) or 0 end
    end
    self.tiles,self.width,self.height = tiles,w,h
    self.revision = self.revision+1
end
function Tilemap:setTiles(data,w)
    assert(math.tointeger(w) and w > 0,"Invalid tilemap width")
    self.width,self.height = w,math.ceil(#data/w)
    self.tiles = {}
    for i=1,self.width*self.height do self.tiles[i] = data[i] or 0 end
    self.revision = self.revision+1
end
function Tilemap:getTiles() return table.move(self.tiles,1,#self.tiles,1,{}),self.width end
function Tilemap:getTileAtPosition(x,y)
    if x>=1 and y>=1 and x<=self.width and y<=self.height then return self.tiles[(y-1)*self.width+x] end
end
function Tilemap:setTileAtPosition(x,y,id)
    if self:getTileAtPosition(x,y) ~= nil then
        self.tiles[(y-1)*self.width+x] = id
        self.revision = self.revision+1
    end
end
function Tilemap:draw(x,y,sx,sy,sw,sh)
    local w,h = self:getTileSize()
    if w == 0 or h == 0 then return end
    if type(sx) == "table" then sx,sy,sw,sh = sx:unpack() end
    sx,sy = sx or 0,sy or 0
    sw,sh = sw or self.width*w,sh or self.height*h
    local g = playdate.graphics
    g.pushContext()
    if canvas.spriteViewport(x+sx,y+sy,sw,sh,false) then
        local left,top = sx+canvas.clipLeft(),sy+canvas.clipTop()
        local right,bottom = left+canvas.clipWidth(),top+canvas.clipHeight()
        for row=math.max(1,math.floor(top/h)+1),math.min(self.height,math.ceil(bottom/h)) do
            for col=math.max(1,math.floor(left/w)+1),math.min(self.width,math.ceil(right/w)) do
                local id = self.tiles[(row-1)*self.width+col]
                if id > 0 then self.images:drawImage(id,(col-1)*w-sx,(row-1)*h-sy) end
            end
        end
    end
    g.popContext()
end
function Tilemap:drawIgnoringOffset(...)
    local g = playdate.graphics
    g.pushContext()
    g.setDrawOffset(0,0)
    self:draw(...)
    g.popContext()
end
function Tilemap:getCollisionRects(emptyIDs)
    local empty,rects,previous = {[0]=true},{},{}
    for _,id in ipairs(emptyIDs or {}) do empty[id] = true end
    for y=1,self.height do
        local row,x = {},1
        while x <= self.width do
            local start = x
            while x <= self.width and not empty[self:getTileAtPosition(x,y)] do x=x+1 end
            if x > start then
                local width = x-start
                local r = previous[start]
                if r and r.width == width then r.height = r.height+1
                else
                    r = rect.new(start-1,y-1,width,1)
                    rects[#rects+1] = r
                end
                row[start] = r
            end
            x=x+1
        end
        previous = row
    end
    return rects
end
