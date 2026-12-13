local point, vector, rect, line = {}, {}, {}, {}
point.__index, vector.__index, rect.__index, line.__index = point, vector, rect, line
local geometry = {point=point, vector2D=vector, rect=rect, lineSegment=line}

function point.new(x,y) return setmetatable({x=x or 0,y=y or 0},point) end
function vector.new(x,y) return setmetatable({x=x or 0,y=y or 0},vector) end
function rect.new(x,y,w,h)
    return setmetatable({x=x or 0,y=y or 0,width=w or 0,height=h or 0},rect)
end
function line.new(x1,y1,x2,y2)
    return setmetatable({x1=x1,y1=y1,x2=x2,y2=y2},line)
end
function line:unpack() return self.x1,self.y1,self.x2,self.y2 end
function point:unpack() return self.x,self.y end
vector.unpack = point.unpack
function rect:unpack() return self.x,self.y,self.width,self.height end
local function copy(self) return getmetatable(self).new(self:unpack()) end
point.copy,vector.copy,rect.copy,line.copy = copy,copy,copy,copy
function point:offset(dx,dy) self.x,self.y = self.x+dx,self.y+dy end
function point:offsetBy(dx,dy)
    local result = self:copy()
    result:offset(dx,dy)
    return result
end
rect.offset,rect.offsetBy = point.offset,point.offsetBy
function point:__sub(p) return vector.new(self.x-p.x,self.y-p.y) end
function point:__add(v) return self:offsetBy(v.x,v.y) end
function point:__concat(p) return line.new(self.x,self.y,p.x,p.y) end
function point:squaredDistanceToPoint(p) return (self.x-p.x)^2+(self.y-p.y)^2 end
function point:distanceToPoint(p) return math.sqrt(self:squaredDistanceToPoint(p)) end
function line:pointOnLine(distance,extend)
    local length = self:length()
    local t = length > 0 and distance/length or 0
    if not extend then t = math.max(0,math.min(1,t)) end
    return point.new(self.x1+t*(self.x2-self.x1),self.y1+t*(self.y2-self.y1))
end
function line:midPoint() return point.new((self.x1+self.x2)/2,(self.y1+self.y2)/2) end
function line:segmentVector() return vector.new(self.x2-self.x1,self.y2-self.y1) end
function line:length() return self:segmentVector():magnitude() end
function vector.newPolar(length,angle)
    local a = math.rad(angle)
    return vector.new(length*math.sin(a),-length*math.cos(a))
end
function vector:dotProduct(v) return self.x*v.x+self.y*v.y end
function vector:magnitudeSquared() return self:dotProduct(self) end
function vector:magnitude() return math.sqrt(self:magnitudeSquared()) end
function vector:scale(s) self.x,self.y = self.x*s,self.y*s end
function vector:scaledBy(s) return vector.new(self.x*s,self.y*s) end
function vector:addVector(v) self.x,self.y = self.x+v.x,self.y+v.y end
function vector:normalize()
    local len = self:magnitude()
    if len > 0 then self:scale(1/len) end
end
function vector:normalized()
    local result = self:copy()
    result:normalize()
    return result
end
function vector:projectedAlong(v)
    local len = v:magnitudeSquared()
    return v:scaledBy(len > 0 and self:dotProduct(v)/len or 0)
end
function vector:projectAlong(v) self.x,self.y = self:projectedAlong(v):unpack() end
function vector:angleBetween(v)
    return math.deg(math.atan(self.x*v.y-self.y*v.x,self:dotProduct(v)))
end
function vector:leftNormal() return vector.new(-self.y,self.x) end
function vector:rightNormal() return vector.new(self.y,-self.x) end
function vector:__unm() return self:scaledBy(-1) end
function vector:__add(v) return vector.new(self.x+v.x,self.y+v.y) end
vector.__sub = point.__sub
function vector.__mul(a,b)
    if type(a) == "number" then return b:scaledBy(a) end
    if type(b) == "number" then return a:scaledBy(b) end
    return a:dotProduct(b)
end
function vector:__div(s) return self:scaledBy(1/s) end
function rect:isEmpty() return self.width <= 0 or self.height <= 0 end
function rect:isEqual(r)
    return self.x == r.x and self.y == r.y and self.width == r.width and self.height == r.height
end
function rect:containsPoint(x,y)
    if type(x) == "table" then x,y = x.x,x.y end
    return x >= self.x and y >= self.y and x < self.x+self.width and y < self.y+self.height
end
function rect:containsRect(x,y,w,h)
    if type(x) == "table" then x,y,w,h = x:unpack() end
    return x >= self.x and y >= self.y and x+w <= self.x+self.width and y+h <= self.y+self.height
end
function rect:intersection(r)
    local x,y = math.max(self.x,r.x),math.max(self.y,r.y)
    return rect.new(x,y,math.max(0,math.min(self.x+self.width,r.x+r.width)-x),
        math.max(0,math.min(self.y+self.height,r.y+r.height)-y))
end
function rect:intersects(r) return not self:intersection(r):isEmpty() end
function rect:union(r)
    local x,y = math.min(self.x,r.x),math.min(self.y,r.y)
    return rect.new(x,y,math.max(self.x+self.width,r.x+r.width)-x,
        math.max(self.y+self.height,r.y+r.height)-y)
end
function rect:inset(dx,dy)
    self:offset(dx,dy)
    self.width,self.height = self.width-2*dx,self.height-2*dy
end
function rect:insetBy(dx,dy)
    local result = self:copy()
    result:inset(dx,dy)
    return result
end
function rect.fast_intersection(x,y,w,h,a,b,c,d)
    return rect.new(x,y,w,h):intersection(rect.new(a,b,c,d)):unpack()
end
function rect.fast_union(x,y,w,h,a,b,c,d)
    return rect.new(x,y,w,h):union(rect.new(a,b,c,d)):unpack()
end
function rect:centerPoint() return point.new(self.x+self.width/2,self.y+self.height/2) end

local arc,polygon,transform = {},{},{}
arc.__index,polygon.__index,transform.__index = arc,polygon,transform
geometry.arc,geometry.polygon,geometry.affineTransform = arc,polygon,transform

function arc.new(x,y,r,a,b,clockwise)
    if clockwise == nil then clockwise = b >= a end
    return setmetatable({x=x,y=y,radius=r,startAngle=a,endAngle=b,clockwise=clockwise},arc)
end
function arc:isClockwise() return self.clockwise end
function arc:setIsClockwise(flag) self.clockwise=flag end
function arc:copy() return arc.new(self.x,self.y,self.radius,self.startAngle,self.endAngle,self.clockwise) end
function arc:length()
    local sweep = (self.endAngle-self.startAngle)*(self.clockwise and 1 or -1)
    return math.rad(sweep < 0 and sweep%360 or sweep)*self.radius
end
function arc:pointOnArc(distance,extend)
    if not extend then distance=math.max(0,math.min(distance,self:length())) end
    local angle=math.rad(self.startAngle)+(self.clockwise and 1 or -1)*distance/self.radius
    return point.new(self.x+self.radius*math.sin(angle),self.y-self.radius*math.cos(angle))
end

-- Store alternating coordinates so a polygon can be drawn without allocating points.
function polygon.new(...)
    local coords={...}
    if #coords==1 and type(coords[1])=="number" then
        local n=coords[1]
        for i=1,n*2 do coords[i]=0 end
    elseif type(coords[1])=="table" then
        local args=coords
        coords={}
        for i,p in ipairs(args) do coords[2*i-1],coords[2*i]=p.x,p.y end
    end
    return setmetatable(coords,polygon)
end
function polygon:copy() return polygon.new(table.unpack(self)) end
function polygon:count() return #self//2 end
function polygon:getPointAt(i) return point.new(self[2*i-1],self[2*i]) end
function polygon:setPointAt(i,x,y)
    if type(x)=="table" then x,y=x.x,x.y end
    self[2*i-1],self[2*i]=x,y
end
function polygon:isClosed() return self[1]==self[#self-1] and self[2]==self[#self] end
function polygon:close() if not self:isClosed() then self:setPointAt(self:count()+1,self[1],self[2]) end end
function polygon:getBounds()
    local l,t,r,b=self[1],self[2],self[1],self[2]
    for i=3,#self,2 do
        l,t=math.min(l,self[i]),math.min(t,self[i+1])
        r,b=math.max(r,self[i]),math.max(b,self[i+1])
    end
    return l,t,r-l,b-t
end
function polygon:getBoundsRect() return rect.new(self:getBounds()) end
function polygon:length()
    local total=0
    for i=3,#self,2 do total=total+math.sqrt((self[i]-self[i-2])^2+(self[i+1]-self[i-1])^2) end
    return total
end
function polygon:pointOnPolygon(distance,extend)
    for i=3,#self,2 do
        local segment=line.new(self[i-2],self[i-1],self[i],self[i+1])
        local len=segment:length()
        if distance<=len or i==#self-1 then return segment:pointOnLine(distance,extend) end
        distance=distance-len
    end
    return self:getPointAt(1)
end

-- Compose each operation in screen coordinates, in the order called.
function transform.new(a,b,c,d,tx,ty)
    return setmetatable({a or 1,b or 0,c or 0,d or 1,tx or 0,ty or 0},transform)
end
function transform:reset() self[1],self[2],self[3],self[4],self[5],self[6]=1,0,0,1,0,0 end
function transform:copy() return transform.new(table.unpack(self)) end
function transform:translate(x,y) self[5],self[6]=self[5]+x,self[6]+y end
function transform:transformXY(x,y)
    return self[1]*x+self[3]*y+self[5],self[2]*x+self[4]*y+self[6]
end
function transform:concat(other)
    for i=1,5,2 do
        local x,y=other:transformXY(self[i],self[i+1])
        if i<5 then x,y=x-other[5],y-other[6] end
        self[i],self[i+1]=x,y
    end
end
function transform:scale(x,y) self:concat(transform.new(x,0,0,y or x)) end
function transform:rotate(angle,x,y)
    if type(x)=="table" then x,y=x.x,x.y end
    if x then self:translate(-x,-y) end
    local c,s=math.cos(math.rad(angle)),math.sin(math.rad(angle))
    self:concat(transform.new(c,s,-s,c))
    if x then self:translate(x,y) end
end
function transform:transformedLineSegment(l)
    local x,y=self:transformXY(l.x1,l.y1)
    return line.new(x,y,self:transformXY(l.x2,l.y2))
end
function transform:transformedPoint(p) return point.new(self:transformXY(p.x,p.y)) end
function transform:transformedPolygon(p)
    local result=p:copy()
    for i=1,#p,2 do result[i],result[i+1]=self:transformXY(p[i],p[i+1]) end
    return result
end
function polygon:__mul(t) return t:transformedPolygon(self) end
function point:__mul(t) return t:transformedPoint(self) end
