local loaded={}
local core={object=true,graphics=true,timer=true,keyboard=true,sprites=true}
function import(path)
    while path:match("^%.?/") do path=path:gsub("^%.?/","") end
    path=path:gsub("%.lua$","")
    if loaded[path] then return end
    if core[path:match("^CoreLibs/(.+)$")] then return end
    if path:match("%.%w+$") and web.hasAsset(path) then return end
    local missing="Unsupported or missing import: "..path
    local chunk,err
    if compiledScripts then
        chunk,err=loadfile("/scripts/"..path..".luac","b")
        if not chunk then error(missing.." ("..err..")",2) end
    else
        local source=assert(web.source(path),missing)
        chunk=assert(load(source,"@"..path..".lua","t"))
    end
    loaded[path]=true
    return chunk()
end
function table.indexOfElement(list,element)
    for i,value in ipairs(list) do if value==element then return i end end
end
function table.shallowcopy(source,dest)
    dest=dest or {}
    for key,value in pairs(source) do dest[key]=value end
    return dest
end
function table.deepcopy(source)
    local seen={}
    local function copy(value)
        if type(value)~="table" then return value end
        if seen[value] then return seen[value] end
        local dest={}
        seen[value]=dest
        for k,v in pairs(value) do dest[copy(k)]=copy(v) end
        return dest
    end
    return copy(source)
end
-- Standard Lua does not expose table capacity hints.
function table.create() return {} end

local pd={metadata=metadata,geometry=geometry}
playdate=pd
local g={kColorBlack=0,kColorWhite=1,kColorClear=2,kDrawModeCopy=0,kDrawModeFillWhite=1,kLineCapStyleRound="round",kLineCapStyleButt="butt"}
pd.graphics=g
g.tilemap=Tilemap
g.kStrokeInside,g.kStrokeCentered,g.kStrokeOutside=-1,0,1
g.kDrawModeFillBlack,g.kDrawModeWhiteTransparent,g.kDrawModeBlackTransparent=2,3,4
g.kDrawModeInverted,g.kDrawModeXOR,g.kDrawModeNXOR=5,6,7
for _,k in ipairs({"getColor","getLineWidth","getImageDrawMode","setStrokeLocation","getStrokeLocation","perlin","perlinArray"}) do g[k]=canvas[k] end
for _,k in ipairs({"clear","clearClipRect","setClipRect","setColor","setLineWidth","setLineCapStyle","setDrawOffset","setImageDrawMode"}) do g[k]=canvas[k] end
for name,kind in pairs({Rect="rect",RoundRect="round",CircleAtPoint="circle",EllipseInRect="ellipse",Polygon="polygon",Triangle="polygon"}) do
    local function shape(mode,first,...)
        if getmetatable(first)==geometry.polygon then
            local width=...
            if width then canvas.push(); canvas.setLineWidth(width) end
            canvas.shape(mode,kind,table.unpack(first))
            if width then canvas.pop() end
        elseif getmetatable(first)==geometry.point then canvas.shape(mode,kind,first.x,first.y,...)
        elseif getmetatable(first)==geometry.rect then
            canvas.shape(mode,kind,first.x,first.y,first.width,first.height,...)
        else canvas.shape(mode,kind,first,...) end
    end
    g["draw"..name]=function(...) shape("stroke",...) end
    g["fill"..name]=function(...) shape("fill",...) end
end
function g.drawArc(x,y,r,a,b)
    if getmetatable(x)==arc then
        canvas.shape("stroke","arc",x.x,x.y,x.radius,x.startAngle,x.endAngle,x.clockwise)
    else canvas.shape("stroke","arc",x,y,r,a,b,b>=a) end
end
local function circleInRect(fn,x,y,w,h)
    if type(x)=="table" then x,y,w,h=x:unpack() end
    fn(x+w/2,y+h/2,math.min(w,h)/2)
end
function g.drawCircleInRect(...) circleInRect(g.drawCircleAtPoint,...) end
function g.fillCircleInRect(...) circleInRect(g.fillCircleAtPoint,...) end
g.drawLine=function(x,y,x2,y2,width)
    if getmetatable(x)==line then
        width=y
        x,y,x2,y2=x:unpack()
    elseif getmetatable(x)==point then
        x,y,x2,y2,width=x.x,x.y,y.x,y.y,x2
    end
    if width then canvas.shape("stroke","line",x,y,x2,y2,width)
    else canvas.shape("stroke","line",x,y,x2,y2) end
end
g.getDrawOffset=function() return canvas.offsetX(),canvas.offsetY() end
function g.setClipRect(x,y,w,h)
    if type(x)=="table" then x,y,w,h=x:unpack() end
    canvas.setClipRect(x,y,w,h)
end
function g.getClipRect() return table.unpack(canvas.clipRect()) end
function g.setStencilImage(image) canvas.stencil(image and image.id) end
function g.clearStencil() canvas.stencil() end
g.clearStencilImage=g.clearStencil
g.drawPixel=function(x,y) g.fillRect(x,y,1,1) end
g.setPattern=canvas.pattern
local bayer={0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5}
function g.setDitherPattern(alpha)
    local ink=canvas.inkColor()
    local rows={}
    for y=0,7 do
        local row=0
        for x=0,7 do
            local below=bayer[(y%4)*4+x%4+1]<alpha*16
            -- A solid black pen uses alpha as coverage. White and a previously
            -- selected pattern use the complementary Bayer cells.
            if below==(ink==g.kColorBlack) then row=row|(128>>x) end
        end
        -- The Bayer bits select ink coverage; gaps preserve the underlying image.
        rows[y+1]=ink==g.kColorWhite and 255 or 0
        rows[y+9]=row
    end
    canvas.pattern(rows)
end
local Font={}
Font.__index=Font
function Font:getHeight() return canvas.fontHeight(self.name) end
function Font:getTracking() return self.tracking or canvas.fontTracking(self.name) end
function Font:setTracking(n) self.tracking=n end
function Font:getLeading() return self.leading or 0 end
function Font:setLeading(n) self.leading=n end
function Font:getTextWidth(s) return canvas.text(self.name,s,0,0,false,self.tracking) end
function Font:drawText(s,x,y) return canvas.text(self.name,s,x,y,true,self.tracking) end
local function font(name) return setmetatable({name=name},Font) end
local current=font("system")
g.getSystemFont=function(variant) return font(variant or "system") end
g.getFont=function() return current end
g.setFont=function(f) current=f or font("system") end
g.font={new=function(name) if canvas.hasFont(name) then return font(name) end end,kVariantNormal="system",kVariantBold="bold",kVariantItalic="italic"}
g.drawText=function(s,x,y) return current:drawText(s,x,y) end
kTextAlignment={left=0,right=1,center=2}
function g.setFontTracking(n) current:setTracking(n) end
function g.getFontTracking() return current:getTracking() end
local function alignOffset(alignment,width)
    return alignment==1 and width or alignment==2 and width/2 or 0
end
function Font:drawTextAligned(s,x,y,alignment,leading)
    for row in (tostring(s).."\n"):gmatch("(.-)\n") do
        self:drawText(row,x-alignOffset(alignment,self:getTextWidth(row)),y)
        y=y+self:getHeight()+self:getLeading()+(leading or 0)
    end
end
function g.drawTextAligned(...) return current:drawTextAligned(...) end
function g.getTextSize(s)
    local _,breaks=tostring(s):gsub("\n","")
    return current:getTextWidth(s),current:getHeight()*(breaks+1)+current:getLeading()*breaks
end
local function layoutText(draw,s,x,y,w,h,leading,suffix,alignment,f)
    f=f or current
    local lines={}
    for row in (tostring(s).."\n"):gmatch("(.-)\n") do
        local text=""
        for word in row:gmatch("%S+") do
            local nextText=text=="" and word or text.." "..word
            if text~="" and f:getTextWidth(nextText)>w then
                lines[#lines+1]=text
                nextText=word
            end
            text=nextText
        end
        lines[#lines+1]=text
    end
    local height=f:getHeight()
    local step=math.max(1,height+f:getLeading()+(leading or 0))
    local count=math.min(#lines,math.max(0,1+(h-height)//step))
    local width,truncated=0,count<#lines
    for i=1,count do
        local text=lines[i]
        if (i==count and truncated) or f:getTextWidth(text)>w then
            truncated=true
            suffix=suffix or ""
            while #text>0 and f:getTextWidth(text..suffix)>w do
                text=text:sub(1,utf8.offset(text,-1)-1)
            end
            text=text..suffix
        end
        local tw=f:getTextWidth(text)
        if draw then f:drawText(text,x+alignOffset(alignment,w-tw),y+(i-1)*step) end
        width=math.max(width,tw)
    end
    return width,count>0 and (count-1)*step+height or 0,truncated
end
function g.drawTextInRect(s,x,...)
    if type(x)=="table" then return layoutText(true,s,x.x,x.y,x.width,x.height,...) end
    return layoutText(true,s,x,...)
end
function g.getTextSizeForMaxWidth(s,w,leading,f)
    return layoutText(false,s,0,0,w,math.huge,leading,"",0,f)
end
local Image={}
Image.__index=Image
g.kImageUnflipped,g.kImageFlippedX,g.kImageFlippedY,g.kImageFlippedXY=0,1,2,3
function Image:draw(x,y,flip,source)
    if type(x)=="table" then x,y,flip,source=x.x,x.y,y,flip end
    if source then canvas.drawImage(self.id,x,y,flip or 0,source:unpack())
    else canvas.drawImage(self.id,x,y,flip or 0) end
end
function Image:drawSampled(...) canvas.drawSampled(self.id,...) end
-- A bundled PNG may back several image objects until one is edited.
local function writable(img)
    if type(img.id)=="string" then img.id=canvas.duplicate(img.id) end
    return img.id
end
function Image:setMaskImage(mask)
    if mask and (mask.width~=self.width or mask.height~=self.height) then return false end
    self.mask=mask
    canvas.mask(writable(self),mask and writable(mask))
    return true
end
function Image:addMask(opaque)
    return self:setMaskImage(g.image.new(self.width,self.height,opaque==false and 0 or 1))
end
function Image:removeMask() self:setMaskImage(nil) end
function Image:hasMask() return self.mask~=nil end
function Image:getMaskImage() return self.mask end
function Image:blurredImage(radius,passes,dither,pad,xPhase,yPhase)
    local border=pad and radius or 0
    local result=g.image.new(self.width+2*border,self.height+2*border)
    canvas.blur(self.id,result.id,radius,passes,dither,border,xPhase or 0,yPhase or 0)
    return result
end
function Image:fadedImage(alpha)
    local result=self:copy()
    canvas.fade(result.id,alpha)
    return result
end
function Image:drawFaded(x,y,alpha) self:fadedImage(alpha):draw(x,y) end
function Image:drawAnchored(x,y,cx,cy,flip) self:draw(x-self.width*cx,y-self.height*cy,flip) end
function Image:drawCentered(x,y,flip) self:drawAnchored(x,y,.5,.5,flip) end
function Image:drawRotated(x,y,a,sx,sy) canvas.drawRotated(self.id,x,y,a,sx or 1,sy or sx or 1) end
function Image:drawScaled(x,y,sx,sy)
    sy=sy or sx
    self:drawRotated(x+self.width*math.abs(sx)/2,y+self.height*math.abs(sy)/2,0,sx,sy)
end
function Image:drawTiled(x,y,w,h,flip)
    if type(x)=="table" then x,y,w,h,flip=x.x,x.y,x.width,x.height,y end
    canvas.drawTiled(self.id,x,y,w,h,flip or 0)
end
function Image:rotatedImage(a,sx,sy)
    sx,sy=sx or 1,sy or sx or 1
    local c,s=math.abs(math.cos(math.rad(a))),math.abs(math.sin(math.rad(a)))
    local w,h=math.abs(self.width*sx),math.abs(self.height*sy)
    local result=g.image.new(math.ceil(w*c+h*s-1e-8),math.ceil(w*s+h*c-1e-8))
    g.pushContext(result)
    g.setImageDrawMode(g.kDrawModeCopy)
    self:drawRotated(result.width/2,result.height/2,a,sx,sy)
    g.popContext()
    return result
end
function Image:scaledImage(sx,sy) return self:rotatedImage(0,sx,sy) end
function Image:copy() return self:scaledImage(1) end
function Image:clear(color) g.pushContext(self); g.clear(color); g.popContext() end
function Image:sample(x,y) return canvas.sample(self.id,x,y) end
function Image:getSize() return canvas.width(self.id),canvas.height(self.id) end
function Image:__gc() if type(self.id)=="number" then canvas.free(self.id) end end
g.image={}
for i,name in ipairs({"None","DiagonalLine","VerticalLine","HorizontalLine","Screen","Bayer2x2","Bayer4x4",
                     "Bayer8x8","FloydSteinberg","Burkes","Atkinson"}) do
    g.image["kDitherType"..name]=i-1
end
function g.image.new(w,h,color)
    local id
    if type(w)=="number" then id=canvas.make(w,h,color)
    else
        id=w:gsub("^%.?/",""):gsub("%.png$","")
        if not canvas.hasImage(id) then return nil end
    end
    return setmetatable({id=id,width=canvas.width(id),height=canvas.height(id)},Image)
end
function g.getDisplayImage()
    local image=g.image.new(pd.display.getSize())
    canvas.snapshot(image.id)
    return image
end
local ImageTable={}
ImageTable.__index=function(self,key)
    if type(key)=="number" then return self.frames[key] end
    return ImageTable[key]
end
function ImageTable:getLength() return self.count end
ImageTable.__len=ImageTable.getLength
function ImageTable:getSize() return self.columns,math.ceil(self.count/self.columns) end
function ImageTable:getImage(i,y)
    if y then
        if i<1 or i>self.columns or y<1 then return nil end
        i=(y-1)*self.columns+i
    end
    return self.frames[i]
end
function ImageTable:setImage(i,image)
    if i>=1 and i<=self.count then self.frames[i]=image end
end
function ImageTable:drawImage(i,x,y,flip)
    local image=self.frames[i]
    if image then image:draw(x,y,flip) end
end
g.imagetable={new=function(path,columns)
    if type(path)=="number" then
        return setmetatable({count=path,columns=columns or math.max(1,path),frames={}},ImageTable)
    end
    local frames={}
    while true do
        local image=g.image.new(path.."-table-"..(#frames+1))
        if not image then break end
        frames[#frames+1]=image
    end
    if #frames==0 then return nil,"Missing image table: "..path end
    return setmetatable({frames=frames,count=#frames,columns=canvas.sheetColumns(path) or #frames},ImageTable)
end}
local fonts={}
function g.pushContext(img) table.insert(fonts,current);canvas.push(img and writable(img)) end
function g.popContext() current=assert(table.remove(fonts));canvas.pop() end
g.lockFocus,g.unlockFocus=g.pushContext,g.popContext
pd.kButtonLeft,pd.kButtonRight,pd.kButtonUp,pd.kButtonDown,pd.kButtonB,pd.kButtonA=1,2,4,8,16,32
local held,pressed,released,crank,change=0,0,0,0,0
local buttons={LEFT=1,RIGHT=2,UP=4,DOWN=8,B=16,A=32}
local function buttonMask(b)
    if type(b)=="string" then return assert(buttons[b:upper()],"Invalid button "..b) end
    return b
end
pd.buttonIsPressed=function(b) return held&buttonMask(b)~=0 end
pd.buttonJustPressed=function(b) return pressed&buttonMask(b)~=0 end
pd.buttonJustReleased=function(b) return released&buttonMask(b)~=0 end
pd.getButtonState=function() return held,pressed,released end
pd.getCrankPosition=function() return crank end
pd.getCrankChange=function() local d=change;change=0;return d,d end
pd.isCrankDocked=function() return false end
pd.getCurrentTimeMilliseconds=web.now
local start=web.now()
pd.getElapsedTime=function() return (web.now()-start)/1000 end
pd.resetElapsedTime=function() start=web.now() end
pd.getSecondsSinceEpoch=function() local t=web.epoch();return t//1000,t%1000 end
pd.getTime=web.date
local display={setRefreshRate=web.rate,getRefreshRate=web.refreshRate,flush=canvas.flush}
pd.display=display
display.setInverted,display.getInverted=canvas.setInverted,canvas.getInverted
local scale=1
function display.setScale(n)
    assert(n==1 or n==2 or n==4 or n==8,"Invalid display scale")
    scale=n
    canvas.scale(n)
end
function display.getScale() return scale end
function display.getWidth() return 400//scale end
function display.getHeight() return 240//scale end
function display.getSize() return display.getWidth(),display.getHeight() end
function display.getRect() return rect.new(0,0,display.getSize()) end
local resumeAt=0
function pd.stop() resumeAt=math.huge end
function pd.start() resumeAt=0 end
function pd.wait(ms) resumeAt=web.now()+ms end
pd.getFPS=web.fps
pd.drawFPS=function(x,y) g.drawText(web.fps(),x,y) end
local noop=function() end
pd.startAccelerometer=noop;pd.stopAccelerometer=noop;pd.readAccelerometer=function() return 0,0,1 end
pd.datastore={read=web.read,write=web.write}
json={decode=web.decode,encode=web.encode}
-- Text streams only. Writes stay in the current game's browser storage.
local file={kFileRead=1,kFileWrite=2,kFileAppend=4}
pd.file=file
local Stream={}
Stream.__index=Stream
local function filePath(path) return (path:gsub("^%.?/","")) end
function file.open(path,mode)
    path=filePath(path)
    mode=mode or file.kFileRead
    local text=web.readFile(path)
    if mode==file.kFileRead and not text then return nil,"File not found: "..path end
    if mode==file.kFileWrite then text="" end
    return setmetatable({path=path,text=text or "",cursor=1,writable=mode~=file.kFileRead},Stream)
end
function file.exists(path) return web.readFile(filePath(path))~=nil end
function file.getSize(path)
    local text=web.readFile(filePath(path))
    if text then return #text end
end
function Stream:read(n)
    if self.cursor>#self.text then return nil end
    local result=self.text:sub(self.cursor,self.cursor+n-1)
    self.cursor=self.cursor+#result
    return result
end
function Stream:readline()
    if self.cursor>#self.text then return nil end
    local first,last=self.text:find("\r?\n",self.cursor)
    local cr=self.text:find("\r",self.cursor)
    if cr and (not first or cr<first) then first,last=cr,cr end
    local result=self.text:sub(self.cursor,(first or #self.text+1)-1)
    self.cursor=(last or #self.text)+1
    return result
end
function Stream:write(s)
    assert(self.writable,"File is read-only")
    self.text=self.text..s
    return #s
end
function Stream:flush() return not self.writable or web.writeFile(self.path,self.text) end
function Stream:close()
    local ok=self:flush()
    self.text=nil
    return ok
end
local timers,Timer={},{}
pd.timer=Timer
Timer.__index=Timer
function Timer:reset()
    self.currentTime,self.timeLeft,self.value=0,self.duration,self.startValue
    self.last,self.remainingDelay=web.now(),nil
    self.reversed,self.paused,self.active=false,false,true
end
function Timer:pause() self.paused=true end
function Timer:start() self.last,self.paused,self.active=web.now(),false,true end
function Timer:remove() self.removed=true end
function Timer.new(ms,first,...)
    local t=setmetatable({duration=ms,discardOnCompletion=true},Timer)
    if type(first)=="function" then
        t.timerEndedCallback,t.args=first,table.pack(...)
    else
        t.startValue,t.endValue,t.easingFunction=first,...
    end
    t:reset()
    timers[#timers+1]=t
    return t
end
Timer.performAfterDelay=Timer.new
local function fire(t)
    if t.args and t.args.n>0 then t.timerEndedCallback(table.unpack(t.args,1,t.args.n))
    else t.timerEndedCallback(t) end
end
function Timer.keyRepeatTimerWithDelay(initial,interval,callback,...)
    local t=Timer.new(initial,callback,...)
    t.repeats,t.interval=true,interval
    fire(t)
    return t
end
function Timer.keyRepeatTimer(...) return Timer.keyRepeatTimerWithDelay(300,100,...) end
function Timer.allTimers()
    local list={}
    for _,t in ipairs(timers) do if not t.removed then list[#list+1]=t end end
    return list
end
local function advanceTimer(t,now)
    local elapsed=now-t.last
    t.last=now
    if not t.remainingDelay then t.remainingDelay=t.delay or 0 end
    if elapsed<t.remainingDelay then t.remainingDelay=t.remainingDelay-elapsed; return end
    t.currentTime=math.min(t.duration,t.currentTime+elapsed-t.remainingDelay)
    t.timeLeft,t.remainingDelay=t.duration-t.currentTime,0
    if t.startValue and t.endValue then
        local a,b=t.startValue,t.endValue
        if t.reversed then a,b=b,a end
        local ease=t.reversed and t.reverseEasingFunction or t.easingFunction
        if t.timeLeft==0 then t.value=b
        elseif ease then t.value=ease(t.currentTime,a,b-a,t.duration,t.easingAmplitude,t.easingPeriod)
        else t.value=a+(b-a)*t.currentTime/t.duration end
    end
    if t.updateCallback then t.updateCallback(t) end
    if t.timeLeft>0 or t.removed then return end
    if t.reverses and not t.reversed then
        t.reversed,t.currentTime,t.timeLeft=true,0,t.duration
        return
    end
    t.active=false
    if t.timerEndedCallback then fire(t) end
    if t.interval then t.duration=t.interval end
    if t.repeats then t:reset()
    elseif not t.active and t.discardOnCompletion then t:remove() end
end
function Timer.updateTimers()
    local now=web.now()
    for i=#timers,1,-1 do
        local t=timers[i]
        if t.active and not t.paused and not t.removed then advanceTimer(t,now) end
        if t.removed then table.remove(timers,i) end
    end
end
local menu={}
function menu:addOptionsMenuItem(label,options,value,fn)
    local id=web.menu(label,options,value,fn)
    return {setValue=function(_,v) web.menuValue(id,v) end}
end
function menu:addCheckmarkMenuItem(label,value,fn) return self:addOptionsMenuItem(label,nil,value,fn) end
function menu:addMenuItem(label,fn) return self:addOptionsMenuItem(label,nil,nil,fn) end
pd.getSystemMenu=function() return menu end
local kb={isVisible=web.editing,left=function() return 224 end,setCapitalizationBehavior=noop}
pd.keyboard=kb
kb.show=function(s)
    kb.text=s or ""
    web.edit(kb.text,function(text,ok)
        kb.text=text
        if kb.textChangedCallback then kb.textChangedCallback() end
        if kb.keyboardWillHideCallback then kb.keyboardWillHideCallback(ok) end
        if kb.keyboardDidHideCallback then kb.keyboardDidHideCallback() end
    end)
end
local snd={kWaveSine="sine",kWaveSquare="square",kWaveTriangle="triangle",kWaveSawtooth="sawtooth",kWaveNoise="noise",kFilterLowPass="lowpass",getCurrentTime=web.soundTime}
pd.sound=snd
local nextSynth=0
snd.synth={new=function(wave)
    nextSynth=nextSynth+1
    local s={id=nextSynth,wave=wave or "square",volume=1,adsr={0,.03,.8,.05}}
    function s:setADSR(...) self.adsr={...} end
    function s:setAttack(v) self.adsr[1]=v end
    function s:setDecay(v) self.adsr[2]=v end
    function s:setSustain(v) self.adsr[3]=v end
    function s:setRelease(v) self.adsr[4]=v end
    function s:copy()
        local copy=snd.synth.new(self.wave)
        copy:setADSR(table.unpack(self.adsr))
        copy.volume,copy.env,copy.filter=self.volume,self.env,self.filter
        return copy
    end
    function s:setWaveform(wave) self.wave=wave end
    function s:setVolume(v) self.volume=v end
    function s:getVolume() return self.volume end
    function s:setFrequencyMod(env) self.env=env end
    function s:playNote(freq,volume,length,when,left,right)
        local sample=type(self.wave)=="table" and self.wave.key or nil
        return web.note({id=self.id, wave=sample and "sample" or self.wave, freq=freq,
            volume=(volume or 1)*self.volume, length=length, when=when, adsr=self.adsr,
            scale=self.env and self.env.scale, glide=self.env and self.env.decay,
            cutoff=self.filter and self.filter.freq, resonance=self.filter and self.filter.resonance,
            stereoLeft=left, stereoRight=right, sampleKey=sample})
    end
    function s:playMIDINote(note,volume,length,when)
        return self:playNote(440*2^((note-69)/12),volume,length,when)
    end
    function s:noteOff(when) web.releaseNote(self.id,when) end
    function s:stop() web.stopNote(self.id) end
    return s
end}
snd.envelope={new=function(a,d) return {decay=d,setScale=function(self,s) self.scale=s end,trigger=noop} end}
snd.channel={new=function() return {addEffect=function(self,f) self.filter=f end,addSource=function(self,s) s.filter=self.filter end} end}
snd.twopolefilter={new=function() return {setFrequency=function(self,f) self.freq=f end,setResonance=function(self,r) self.resonance=r end} end}
local handlers={}
pd.inputHandlers={}
function pd.inputHandlers.push(handler,mask)
    handlers[#handlers+1]={table=handler,mask=mask}
end
function pd.inputHandlers.pop()
    local top=table.remove(handlers)
    return top and top.table
end
local function dispatch(name,...)
    for i=#handlers,1,-1 do
        local entry=handlers[i]
        if entry.table[name] then return entry.table[name](...) end
        if entry.mask then return end
    end
    if pd[name] then return pd[name](...) end
end
function runFrame(h,p,r,c,d)
    held,pressed,released,crank,change=h,p,r,c,change+d
    for bit,name in ipairs({"left","right","up","down","B","A"}) do
        local mask=1<<(bit-1)
        if p&mask~=0 then dispatch(name.."ButtonDown") end
        if r&mask~=0 then dispatch(name.."ButtonUp") end
    end
    if d~=0 then dispatch("cranked",d,d) end
    if web.now()>=resumeAt then pd.update() end
end
installSprites(g)
installSound(snd)
import("main")
assert(type(pd.update)=="function","Game must define playdate.update")
