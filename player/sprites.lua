-- The sprite display list and collision world belong to one game runtime.
local function installSprites(gfx)
    Object = {className="Object"}
    Object.__index, Object.class = Object, Object
    function Object:init() end
    function Object.baseObject() return {} end
    function Object:isa(kind)
        local current = self
        while current do
            if current == kind then return true end
            current = current.super
        end
        return false
    end
    local function construct(kind, ...)
        local instance = setmetatable(kind.baseObject(), kind)
        instance.super = kind
        instance:init(...)
        return instance
    end
    function class(name, properties, namespace)
        return {extends=function(base)
            if type(base) == "string" then base = assert(_G[base], "Unknown base class") end
            base = base or Object
            local kind = properties or {}
            kind.__index, kind.class, kind.className, kind.super = kind, kind, name, base
            for key, value in pairs(base) do
                if type(key) == "string" and key:sub(1,2) == "__" and kind[key] == nil then
                    kind[key] = value
                end
            end
            setmetatable(kind, {__index=base, __call=construct})
            local scope = namespace or _G
            scope[name] = kind
            return kind
        end}
    end
    local Sprite = setmetatable({className="Sprite", super=Object}, {__index=Object})
    Sprite.class = Sprite
    Sprite.__index = Sprite
    gfx.sprite = Sprite
    local sprites, serial = {}, 0
    local background = gfx.kColorWhite

    function Sprite.baseObject()
        return {
            x=0, y=0, width=0, height=0, centerX=.5, centerY=.5, zIndex=0,
            visible=true, updatesEnabled=true, collisionsEnabled=true,
            groupMask=0, collidesWithGroupsMask=0, tag=0
        }
    end
    function Sprite.new(image, colonImage)
        if image == Sprite then image = colonImage end
        return construct(Sprite, image)
    end
    function Sprite:init(image)
        if image then self:setImage(image) end
    end
    function Sprite:setImage(image, flip)
        self.image, self.flip = image, flip or 0
        if image then self.width, self.height = image:getSize() end
    end
    function Sprite:getImage() return self.image end
    function Sprite:setSize(w, h)
        if not self.image then self.width, self.height = w, h end
    end
    function Sprite:getSize() return self.width, self.height end
    function Sprite:setCenter(x, y) self.centerX, self.centerY = x, y end
    function Sprite:getCenter() return self.centerX, self.centerY end
    local function xy(x, y)
        if type(x) == "table" then return x.x, x.y end
        return x, y
    end
    function Sprite:moveTo(x, y) self.x, self.y = xy(x, y) end
    function Sprite:moveBy(dx, dy)
        dx, dy = xy(dx, dy)
        self:moveTo(self.x + dx, self.y + dy)
    end
    function Sprite:getPosition() return self.x, self.y end
    function Sprite:getBounds()
        return self.x - self.width*self.centerX, self.y - self.height*self.centerY, self.width, self.height
    end
    local function unpackRect(x, y, w, h)
        if type(x) == "table" then return x.x, x.y, x.width, x.height end
        return x, y, w, h
    end
    function Sprite:setBounds(x, y, w, h)
        x, y, w, h = unpackRect(x, y, w, h)
        self:setSize(w, h)
        self:moveTo(x + self.width*self.centerX, y + self.height*self.centerY)
    end
    function Sprite:setZIndex(z) self.zIndex = z end
    function Sprite:getZIndex() return self.zIndex end
    function Sprite:setTag(tag) self.tag = tag end
    function Sprite:getTag() return self.tag end
    function Sprite:setVisible(flag) self.visible = flag end
    function Sprite:isVisible() return self.visible end
    function Sprite:setUpdatesEnabled(flag) self.updatesEnabled = flag end
    function Sprite:setCollisionsEnabled(flag) self.collisionsEnabled = flag end
    function Sprite:setIgnoresDrawOffset(flag) self.ignoresOffset = flag end
    function Sprite:markDirty() end -- The renderer redraws the entire sprite layer.
    function Sprite:add()
        if self._order then return end
        serial = serial + 1
        self._order = serial
        sprites[#sprites+1] = self
    end
    function Sprite:remove()
        if not self._order then return end
        for i, sprite in ipairs(sprites) do
            if sprite == self then table.remove(sprites, i); break end
        end
        self._order = nil
    end
    Sprite.addSprite, Sprite.removeSprite = Sprite.add, Sprite.remove
    function Sprite.getAllSprites() return {table.unpack(sprites)} end
    function Sprite.spriteCount() return #sprites end
    function Sprite.removeAll()
        for _, sprite in ipairs(sprites) do sprite._order = nil end
        sprites = {}
    end
    function gfx.setBackgroundColor(color) background = color end
    function gfx.getBackgroundColor() return background end
    local backgroundSprite
    function Sprite.setBackgroundDrawingCallback(callback)
        if not callback then
            if backgroundSprite then backgroundSprite:remove() end
            backgroundSprite = nil
            return
        end
        if not backgroundSprite then
            backgroundSprite = Sprite.new()
            backgroundSprite:setBounds(0,0,playdate.display.getWidth(),playdate.display.getHeight())
            backgroundSprite:setZIndex(-32768)
            backgroundSprite:setUpdatesEnabled(false)
            backgroundSprite:setIgnoresDrawOffset(true)
        end
        backgroundSprite.draw = function(_, ...) callback(...) end
        backgroundSprite:add()
        return backgroundSprite
    end
    function Sprite.redrawBackground() end -- Full redraw on the next sprite update.
    function Sprite.drawSprites()
        local list = Sprite.getAllSprites()
        table.sort(list, function(a,b)
            if a.zIndex == b.zIndex then return a._order < b._order end
            return a.zIndex < b.zIndex
        end)
        if background ~= gfx.kColorClear then gfx.clear(background) end
        for _, s in ipairs(list) do
            if s._order and s.visible and (s.image or s.draw) then
                local x,y,w,h = s:getBounds()
                gfx.pushContext()
                if canvas.spriteViewport(x,y,w,h,s.ignoresOffset or false) then
                    if s.image then s.image:draw(0,0,s.flip)
                    else s:draw(0,0,w,h) end
                end
                gfx.popContext()
            end
        end
    end
    function Sprite.update()
        for _, s in ipairs(Sprite.getAllSprites()) do
            if s._order and s.updatesEnabled and s.update ~= Sprite.update then s:update() end
        end
        Sprite.drawSprites()
    end
    local function rect(x,y,w,h) return {x=x,y=y,width=w,height=h} end
    function Sprite:setCollideRect(x,y,w,h)
        self._hitbox = rect(unpackRect(x,y,w,h))
    end
    function Sprite:clearCollideRect() self._hitbox = nil end
    function Sprite:getCollideBounds()
        if self._hitbox then return unpackRect(self._hitbox) end
    end
    function Sprite:getCollideRect()
        if self._hitbox then return rect(self:getCollideBounds()) end
    end
    function Sprite.addEmptyCollisionSprite(x,y,w,h)
        x,y,w,h = unpackRect(x,y,w,h)
        local s = Sprite.new()
        s:setBounds(x,y,w,h)
        s:setCollideRect(0,0,w,h)
        s:setUpdatesEnabled(false)
        s:setVisible(false)
        s:add()
        return s
    end
    local function groupsMask(groups)
        if type(groups) == "number" then groups = {groups} end
        local mask = 0
        for _, group in ipairs(groups) do
            assert(group >= 1 and group <= 32, "Collision groups range from 1 to 32")
            mask = mask | (1 << (group-1))
        end
        return mask
    end
    function Sprite:setGroups(groups) self.groupMask = groupsMask(groups) end
    function Sprite:setCollidesWithGroups(groups) self.collidesWithGroupsMask = groupsMask(groups) end
    function Sprite:setGroupMask(mask) self.groupMask = mask end
    function Sprite:getGroupMask() return self.groupMask end
    function Sprite:resetGroupMask() self.groupMask = 0 end
    function Sprite:setCollidesWithGroupsMask(mask) self.collidesWithGroupsMask = mask end
    function Sprite:getCollidesWithGroupsMask() return self.collidesWithGroupsMask end
    function Sprite:resetCollidesWithGroupsMask() self.collidesWithGroupsMask = 0 end

    local function worldRect(s,x,y)
        local r = s._hitbox
        return rect(x - s.width*s.centerX + r.x, y - s.height*s.centerY + r.y, r.width, r.height)
    end
    local function overlaps(a,b)
        return a.x < b.x+b.width and b.x < a.x+a.width
           and a.y < b.y+b.height and b.y < a.y+a.height
    end
    local function canHit(s,other)
        local mask, groups = s.collidesWithGroupsMask, other.groupMask
        return other ~= s and other.collisionsEnabled and other._hitbox
           and ((mask == 0 and groups == 0) or (mask & groups ~= 0))
    end
    function Sprite:overlappingSprites()
        local hits = {}
        if self.collisionsEnabled and self._hitbox then
            local r = worldRect(self,self.x,self.y)
            for _, other in ipairs(sprites) do
                if canHit(self,other) and overlaps(r,worldRect(other,other.x,other.y)) then
                    hits[#hits+1] = other
                end
            end
        end
        return hits
    end

    -- Entry and exit times on one axis for a moving interval against a fixed one.
    local function slab(lo,hi,otherLo,otherHi,velocity)
        if velocity > 0 then return (otherLo-hi)/velocity, (otherHi-lo)/velocity end
        if velocity < 0 then return (otherHi-lo)/velocity, (otherLo-hi)/velocity end
        if lo < otherHi and otherLo < hi then return -math.huge, math.huge end
        return math.huge, -math.huge
    end
    local function contact(a,b,dx,dy)
        local inside = overlaps(a,b)
        local priority
        if inside then
            local left,right = b.x-a.x-a.width, b.x+b.width-a.x
            local up,down = b.y-a.y-a.height, b.y+b.height-a.y
            local px = math.abs(left) < right and left or right
            local py = math.abs(up) < down and up or down
            priority = -math.min(a.width,math.abs(px)) * math.min(a.height,math.abs(py))
            if dx == 0 and dy == 0 then
                if math.abs(px) < math.abs(py) then return priority, px<0 and -1 or 1, 0, px, 0, true end
                return priority, 0, py<0 and -1 or 1, 0, py, true
            end
        end
        local tx,ex = slab(a.x,a.x+a.width,b.x,b.x+b.width,dx)
        local ty,ey = slab(a.y,a.y+a.height,b.y,b.y+b.height,dy)
        local t = math.max(tx,ty)
        if not inside and (t < 0 or t >= 1 or t >= math.min(ex,ey)) then return end
        local nx,ny = 0,0
        if tx > ty then nx = dx>0 and -1 or 1 else ny = dy>0 and -1 or 1 end
        return priority or t,nx,ny,t*dx,t*dy,inside
    end
    Sprite.kCollisionTypeSlide, Sprite.kCollisionTypeBounce = "slide","bounce"
    Sprite.kCollisionTypeOverlap, Sprite.kCollisionTypeFreeze = "overlap","freeze"

    function Sprite:checkCollisions(goalX,goalY)
        goalX,goalY = xy(goalX,goalY)
        local hits, visited = {}, {}
        local x,y = self.x,self.y
        while self._hitbox and self.collisionsEnabled do
            local dx,dy = goalX-x,goalY-y
            local a = worldRect(self,x,y)
            local first
            for _, other in ipairs(sprites) do
                if not visited[other] and canHit(self,other) then
                    local b = worldRect(other,other.x,other.y)
                    local t,nx,ny,mx,my,inside = contact(a,b,dx,dy)
                    if t and (not first or t < first.ti) then
                        first = {sprite=self,other=other,ti=t,normal={x=nx,y=ny},
                            touch={x=x+mx,y=y+my},move={x=mx,y=my},overlaps=inside,
                            spriteRect=a,otherRect=b}
                    end
                end
            end
            if not first then break end
            local other = first.other
            visited[other] = true
            local response = self.collisionResponse
            if type(response) == "function" then response = response(self,other) end
            response = response or "freeze"
            first.type = response
            hits[#hits+1] = first
            if response ~= "overlap" then
                x,y = first.touch.x,first.touch.y
                if response == "freeze" then goalX,goalY = x,y; break end
                assert(response == "slide" or response == "bounce","Unknown collision response")
                if first.normal.x ~= 0 then goalX = response=="bounce" and 2*x-goalX or x end
                if first.normal.y ~= 0 then goalY = response=="bounce" and 2*y-goalY or y end
                first[response] = {x=goalX,y=goalY}
            end
        end
        return goalX,goalY,hits,#hits
    end
    function Sprite:moveWithCollisions(goalX,goalY)
        local x,y,hits,count = self:checkCollisions(goalX,goalY)
        self:moveTo(x,y)
        return x,y,hits,count
    end
end
