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
local pd={metadata=metadata,geometry=geometry}
playdate=pd
local g={kColorBlack=0,kColorWhite=1,kColorClear=2,kDrawModeCopy=0,kDrawModeFillWhite=1,kLineCapStyleRound="round",kLineCapStyleButt="butt"}
pd.graphics=g
g.tilemap=Tilemap
for _,k in ipairs({"clear","clearClipRect","setClipRect","setColor","setLineWidth","setLineCapStyle","setDrawOffset","setImageDrawMode"}) do g[k]=canvas[k] end
for name,kind in pairs({Rect="rect",RoundRect="round",CircleAtPoint="circle",EllipseInRect="ellipse",Polygon="polygon",Triangle="polygon"}) do
    local function shape(mode,first,...)
        if getmetatable(first)==geometry.rect then
            canvas.shape(mode,kind,first.x,first.y,first.width,first.height,...)
        else canvas.shape(mode,kind,first,...) end
    end
    g["draw"..name]=function(...) shape("stroke",...) end
    g["fill"..name]=function(...) shape("fill",...) end
end
g.drawLine=function(x,...)
    if getmetatable(x)==line then canvas.shape("stroke","line",x:unpack())
    else canvas.shape("stroke","line",x,...) end
end
g.getDrawOffset=function() return canvas.offsetX(),canvas.offsetY() end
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
function Font:getTextWidth(s) return canvas.text(self.name,s,0,0,false) end
function Font:drawText(s,x,y) return canvas.text(self.name,s,x,y,true) end
local function font(name) return setmetatable({name=name},Font) end
local current=font("system")
g.getSystemFont=function(variant) return font(variant or "system") end
g.getFont=function() return current end
g.setFont=function(f) current=f or font("system") end
g.font={new=function(name) if canvas.hasFont(name) then return font(name) end end,kVariantNormal="system",kVariantBold="bold",kVariantItalic="italic"}
g.drawText=function(s,x,y) return current:drawText(s,x,y) end
g.getTextSize=function(s) return current:getTextWidth(s),current:getHeight() end
local Image={}
Image.__index=Image
g.kImageUnflipped,g.kImageFlippedX,g.kImageFlippedY,g.kImageFlippedXY=0,1,2,3
function Image:draw(x,y,flip) canvas.drawImage(self.id,x,y,flip or 0) end
function Image:sample(x,y) return canvas.sample(self.id,x,y) end
function Image:getSize() return canvas.width(self.id),canvas.height(self.id) end
function Image:__gc() if type(self.id)=="number" then canvas.free(self.id) end end
g.image={kDitherTypeBayer4x4=1}
function g.image.new(w,h,color)
    local id=w
    if type(w)=="number" then id=canvas.make(w,h,color)
    elseif not canvas.hasImage(id) then return nil end
    return setmetatable({id=id},Image)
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
function g.pushContext(img) table.insert(fonts,current);canvas.push(img and img.id) end
function g.popContext() current=assert(table.remove(fonts));canvas.pop() end
pd.kButtonLeft,pd.kButtonRight,pd.kButtonUp,pd.kButtonDown,pd.kButtonB,pd.kButtonA=1,2,4,8,16,32
local held,pressed,released,crank,change=0,0,0,0,0
pd.buttonIsPressed=function(b) return held&b~=0 end
pd.buttonJustPressed=function(b) return pressed&b~=0 end
pd.buttonJustReleased=function(b) return released&b~=0 end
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
pd.display={setRefreshRate=web.rate,getWidth=function() return 400 end,getHeight=function() return 240 end}
pd.drawFPS=function(x,y) g.drawText(web.fps(),x,y) end
local noop=function() end
pd.startAccelerometer=noop;pd.stopAccelerometer=noop;pd.readAccelerometer=function() return 0,0,1 end
pd.datastore={read=web.read,write=web.write}
local timers={}
local function delay(ms,fn,...)
    local timer={at=web.now()+ms,fn=fn,args=table.pack(...)}
    function timer:remove() self.cancelled=true end
    table.insert(timers,timer)
    return timer
end
pd.timer={new=delay,performAfterDelay=delay,updateTimers=function()
    for i=#timers,1,-1 do
        local t=timers[i]
        if t.cancelled or t.at<=web.now() then
            table.remove(timers,i)
            if not t.cancelled then t.fn(table.unpack(t.args,1,t.args.n)) end
        end
    end
end}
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
    function s:setVolume(v) self.volume=v end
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
function runFrame(h,p,r,c,d)
    held,pressed,released,crank,change=h,p,r,c,change+d
    for bit,name in ipairs({"left","right","up","down","B","A"}) do
        local mask=1<<(bit-1)
        if p&mask~=0 and pd[name.."ButtonDown"] then pd[name.."ButtonDown"]() end
        if r&mask~=0 and pd[name.."ButtonUp"] then pd[name.."ButtonUp"]() end
    end
    if d~=0 and pd.cranked then pd.cranked(d,d) end
    pd.update()
end
installSprites(g)
installSound(snd)
import("main")
assert(type(pd.update)=="function","Game must define playdate.update")
