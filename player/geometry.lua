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
function rect:centerPoint() return point.new(self.x+self.width/2,self.y+self.height/2) end
