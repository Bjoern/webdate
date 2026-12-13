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
    local screen = rect.new(0,0,playdate.display.getWidth(),playdate.display.getHeight())
    local dirty, alwaysRedraw = screen,false
    local lastClip
    local function invalidate(r)
        if not r then return end
        r = screen:intersection(r)
        if not r:isEmpty() then dirty = dirty and dirty:union(r) or r end
    end
    function Sprite.addDirtyRect(x,y,w,h)
        if type(x) == "table" then x,y,w,h = x:unpack() end
        local left,top = math.floor(x),math.floor(y)
        invalidate(rect.new(left,top,math.ceil(x+w)-left,math.ceil(y+h)-top))
    end
    function Sprite.setAlwaysRedraw(flag) alwaysRedraw = flag end

    function Sprite.baseObject()
        return {
            x=0, y=0, width=0, height=0, centerX=.5, centerY=.5, zIndex=0,
            visible=true, _updatesEnabled=true, _collisionsEnabled=true,
            groupMask=0, collidesWithGroupsMask=0, tag=0, scaleX=1, scaleY=1, rotation=0
        }
    end
    function Sprite.new(image, colonImage)
        if image == Sprite then image = colonImage end
        return construct(Sprite, image)
    end
    function Sprite:init(image)
        if image then self:setImage(image) end
    end
    local function updateImageBounds(s)
        if not s.image then return end
        local w,h = s.image:getSize()
        w,h = math.abs(w*s.scaleX),math.abs(h*s.scaleY)
        local angle = math.rad(s.rotation)
        local c,t = math.abs(math.cos(angle)),math.abs(math.sin(angle))
        s.width,s.height = math.ceil(w*c+h*t-1e-10),math.ceil(w*t+h*c-1e-10)
        s:markDirty()
    end
    function Sprite:setImage(image, flip)
        self.image, self.flip, self.tilemap = image, flip or 0,nil
        updateImageBounds(self)
        self:markDirty()
    end
    function Sprite:setScale(x,y)
        self.scaleX,self.scaleY = x,y or x
        updateImageBounds(self)
    end
    function Sprite:getScale() return self.scaleX,self.scaleY end
    function Sprite:setRotation(angle,x,y)
        self.rotation = angle
        if x then self.scaleX,self.scaleY = x,y or x end
        updateImageBounds(self)
    end
    function Sprite:getRotation() return self.rotation end
    function Sprite:setImageFlip(flip) self.flip=flip; self:markDirty() end
    function Sprite:getImageFlip() return self.flip or 0 end
    function Sprite:setTilemap(map)
        self.tilemap,self.image = map,nil
        if map then self.width,self.height = map:getPixelSize() end
        self:markDirty()
    end
    function Sprite:getTilemap() return self.tilemap end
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
    function Sprite:getBoundsRect() return geometry.rect.new(self:getBounds()) end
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
    function Sprite:setUpdatesEnabled(flag) self._updatesEnabled = flag end
    function Sprite:setCollisionsEnabled(flag) self._collisionsEnabled = flag end
    function Sprite:setIgnoresDrawOffset(flag) self.ignoresOffset = flag end
    function Sprite:updatesEnabled() return self._updatesEnabled end
    function Sprite:collisionsEnabled() return self._collisionsEnabled end
    function Sprite.getAlwaysRedraw() return alwaysRedraw end
    function Sprite:getCenterPoint() return point.new(self.centerX,self.centerY) end
    function Sprite:setAnimator(animator, collide, removeOnCollision)
        self._animator,self._animateCollisions,self._stopOnCollision = animator,collide,removeOnCollision
    end
    function Sprite:removeAnimator() self._animator = nil end
    function Sprite:markDirty() self._dirty = true end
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
        invalidate(self._drawn)
        self._order,self._drawn = nil,nil
    end
    Sprite.addSprite, Sprite.removeSprite = Sprite.add, Sprite.remove
    function Sprite.getAllSprites() return {table.unpack(sprites)} end
    function Sprite.removeSprites(list)
        for _,s in ipairs(list) do s:remove() end
    end
    function Sprite.performOnAllSprites(fn)
        for _,s in ipairs(Sprite.getAllSprites()) do fn(s) end
    end
    function Sprite.spriteCount() return #sprites end
    function Sprite.removeAll()
        for _, sprite in ipairs(sprites) do
            invalidate(sprite._drawn)
            sprite._order,sprite._drawn = nil,nil
        end
        sprites = {}
    end
    function gfx.setBackgroundColor(color)
        if color ~= background then background,dirty = color,screen end
    end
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
        backgroundSprite:markDirty()
        backgroundSprite:add()
        return backgroundSprite
    end
    function Sprite.redrawBackground() dirty = screen end
    function Sprite.drawSprites()
        local list = Sprite.getAllSprites()
        local ox,oy = canvas.offsetX(),canvas.offsetY()
        local clip = canvas.sceneClip()
        local onScreen = canvas.onScreen()
        if canvas.takeExternalDrawing() or alwaysRedraw or lastClip ~= clip or not onScreen then dirty = screen end
        lastClip = onScreen and clip or nil
        for _,s in ipairs(list) do
            local bounds
            if s.tilemap and s._revision ~= s.tilemap.revision then
                s.width,s.height = s.tilemap:getPixelSize()
                s._revision,s._dirty = s.tilemap.revision,true
            end
            if s.visible and (s.image or s.draw or s.tilemap) then
                local x,y,w,h = s:getBounds()
                bounds = rect.new(math.floor(x+(s.ignoresOffset and 0 or ox)),
                    math.floor(y+(s.ignoresOffset and 0 or oy)),math.ceil(w),math.ceil(h))
            end
            if s._dirty or s._z ~= s.zIndex or (bounds and not (s._drawn and bounds:isEqual(s._drawn)))
                or (s._drawn and not bounds) then
                invalidate(s._drawn)
                invalidate(bounds)
            end
            s._drawn,s._z,s._dirty = bounds,s.zIndex,false
        end
        if not dirty then return end
        local damage = dirty
        dirty = nil
        table.sort(list, function(a,b)
            if a.zIndex == b.zIndex then return a._order < b._order end
            return a.zIndex < b.zIndex
        end)
        gfx.pushContext()
        if not canvas.spriteDamage(damage:unpack()) then gfx.popContext(); return end
        if background ~= gfx.kColorClear then gfx.clear(background) end
        for _, s in ipairs(list) do
            if s._order and s._drawn and s._drawn:intersects(damage) then
                local x,y,w,h = s:getBounds()
                gfx.pushContext()
                if canvas.spriteViewport(x,y,w,h,s.ignoresOffset or false) then
                    if s.image then canvas.drawSpriteImage(s.image.id,w,h,s.rotation,s.scaleX,s.scaleY,s.flip)
                    elseif s.tilemap then s.tilemap:draw(0,0)
                    else s:draw(canvas.clipLeft(),canvas.clipTop(),canvas.clipWidth(),canvas.clipHeight()) end
                end
                gfx.popContext()
            end
        end
        gfx.popContext()
    end
    function Sprite.update()
        for _, s in ipairs(Sprite.getAllSprites()) do
            if s._order and s._updatesEnabled then
                local animator = s._animator
                if animator then
                    local p = animator:currentValue()
                    if s._animateCollisions then
                        local _,_,_,count = s:moveWithCollisions(p.x,p.y)
                        if count > 0 and s._stopOnCollision then s:removeAnimator() end
                    else s:moveTo(p.x,p.y) end
                    if s._animator and animator:ended() then s:removeAnimator() end
                end
                if s.update ~= Sprite.update then s:update() end
            end
        end
        Sprite.drawSprites()
    end
    local rect = geometry.rect.new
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
    function Sprite.addWallSprites(map,emptyIDs,ox,oy)
        local walls = {}
        local w,h = map:getTileSize()
        for _,r in ipairs(map:getCollisionRects(emptyIDs)) do
            walls[#walls+1] = Sprite.addEmptyCollisionSprite((ox or 0)+r.x*w,(oy or 0)+r.y*h,r.width*w,r.height*h)
        end
        return walls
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
    local function matchingSprites(test)
        local hits = {}
        for _,s in ipairs(sprites) do
            if s._collisionsEnabled and s._hitbox and test(worldRect(s,s.x,s.y)) then
                hits[#hits+1] = s
            end
        end
        return hits
    end
    function Sprite.querySpritesAtPoint(x,y)
        x,y = xy(x,y)
        return matchingSprites(function(r) return r:containsPoint(x,y) end)
    end
    function Sprite.querySpritesInRect(x,y,w,h)
        local area = rect(unpackRect(x,y,w,h))
        return matchingSprites(function(r) return r:intersects(area) end)
    end
    local function lineInterval(start,delta,lo,hi)
        if delta == 0 then
            if start >= lo and start <= hi then return 0,1 end
            return 1,0
        end
        local a,b = (lo-start)/delta,(hi-start)/delta
        return math.min(a,b),math.max(a,b)
    end
    local function queryLine(details,x1,y1,x2,y2)
        if type(x1) == "table" then x1,y1,x2,y2 = x1:unpack() end
        local dx,dy = x2-x1,y2-y1
        local hits = {}
        for _,s in ipairs(sprites) do
            if s._collisionsEnabled and s._hitbox then
                local r = worldRect(s,s.x,s.y)
                local ax,bx = lineInterval(x1,dx,r.x,r.x+r.width)
                local ay,by = lineInterval(y1,dy,r.y,r.y+r.height)
                local entry,exit = math.max(0,ax,ay),math.min(1,bx,by)
                if entry <= exit and not r:isEmpty() then
                    hits[#hits+1] = {sprite=s,ti1=entry,ti2=exit}
                end
            end
        end
        table.sort(hits,function(a,b)
            if a.ti1 == b.ti1 then return a.sprite._order < b.sprite._order end
            return a.ti1 < b.ti1
        end)
        for i,hit in ipairs(hits) do
            if details then
                hit.entryPoint = point.new(x1+dx*hit.ti1,y1+dy*hit.ti1)
                hit.exitPoint = point.new(x1+dx*hit.ti2,y1+dy*hit.ti2)
            else hits[i] = hit.sprite end
        end
        return hits,#hits
    end
    function Sprite.querySpritesAlongLine(...) return queryLine(false,...) end
    function Sprite.querySpriteInfoAlongLine(...) return queryLine(true,...) end
    local function canHit(s,other)
        local mask, groups = s.collidesWithGroupsMask, other.groupMask
        return other ~= s and other._collisionsEnabled and other._hitbox
           and ((mask == 0 and groups == 0) or (mask & groups ~= 0))
    end
    function Sprite:overlappingSprites()
        local hits = {}
        if self._collisionsEnabled and self._hitbox then
            local r = worldRect(self,self.x,self.y)
            for _, other in ipairs(sprites) do
                if canHit(self,other) and overlaps(r,worldRect(other,other.x,other.y)) then
                    hits[#hits+1] = other
                end
            end
        end
        return hits
    end

    function Sprite.allOverlappingSprites()
        local pairs = {}
        for _,s in ipairs(sprites) do
            for _,other in ipairs(s:overlappingSprites()) do
                if s._order < other._order or not canHit(other,s) then
                    pairs[#pairs+1] = {s,other}
                end
            end
        end
        return pairs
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
        while self._hitbox and self._collisionsEnabled do
            local dx,dy = goalX-x,goalY-y
            local a = worldRect(self,x,y)
            local first
            for _, other in ipairs(sprites) do
                if not visited[other] and canHit(self,other) then
                    local b = worldRect(other,other.x,other.y)
                    local t,nx,ny,mx,my,inside = contact(a,b,dx,dy)
                    if t and (not first or t < first.ti) then
                        first = {sprite=self,other=other,ti=t,normal=vector.new(nx,ny),
                            touch=point.new(x+mx,y+my),move=vector.new(mx,my),overlaps=inside,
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
                first[response] = point.new(goalX,goalY)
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
