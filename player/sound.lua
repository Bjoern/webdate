local function soundClass()
    local class = {}
    class.__index = class
    return class
end

function installSound(snd)
    local Sample, Player = soundClass(), soundClass()
    snd.sample = Sample
    function Sample.new(path)
        local asset = web.audioAsset(path)
        if asset then return setmetatable(asset, Sample) end
        return nil, "Audio asset not found: "..path
    end
    function Sample:getLength() return self.length, self.length end
    function Sample:getSampleRate() return self.rate end
    function Sample:copy()
        return setmetatable({key=self.key, rate=self.rate, length=self.length}, Sample)
    end

    local function newPlayer(file, source)
        local p = setmetatable({file=file, rate=1}, Player)
        p.audio = web.samplePlayer(file)
        p.onEvent = function(event)
            local cb = p[event]
            if cb then
                if event == "fade" then p.fade = nil end
                cb(p, p[event.."Arg"])
            end
        end
        if type(source) == "string" then
            local ok, err = p:load(source)
            if not ok then return nil, err end
        elseif type(source) == "table" then p:setSample(source) end
        return p
    end
    snd.sampleplayer = {new=function(source) return newPlayer(false, source) end}
    snd.fileplayer = {new=function(path) return newPlayer(true, path) end}
    function Player:copy()
        local p = newPlayer(self.file, self.sample)
        p:setRate(self.rate)
        p:setVolume(self:getVolume())
        return p
    end
    function Player:setSample(sample)
        self.sample = sample
        self.audio.load(sample and sample.key)
    end
    function Player:getSample() return self.sample end
    function Player:load(path)
        local sample, err = Sample.new(path)
        if not sample then return false, err end
        self:setSample(sample)
        return true
    end
    function Player:getLength() return self.sample and self.sample.length or 0 end
    function Player:play(count, rate)
        if rate then self:setRate(rate) end
        return self.audio.play(count or 1, self.onEvent)
    end
    function Player:stop()
        local playing = self:isPlaying()
        self.audio.stop()
        if self.file and playing and self.finish then self.finish(self, self.finishArg) end
    end
    function Player:pause() self.audio.pause() end
    function Player:isPlaying() return self.audio.playing() end
    function Player:setVolume(left, right, seconds, callback, arg)
        self.fade, self.fadeArg = callback, arg
        self.audio.volume(left, right or left, seconds or 0, self.onEvent)
        if callback and (seconds or 0) <= 0 then self.fade = nil; callback(self, arg) end
    end
    function Player:getVolume() return table.unpack(self.audio.currentVolume()) end
    function Player:setRate(rate) self.rate = rate; self.audio.rate(rate) end
    function Player:getRate() return self.rate end
    function Player:setOffset(seconds) self.audio.seek(seconds) end
    function Player:getOffset() return self.audio.offset() end
    function Player:setFinishCallback(fn, arg) self.finish, self.finishArg = fn, arg end
    function Player:setLoopRange(first, last, callback, arg)
        self.loop, self.loopArg = callback, arg
        self.audio.range(first, last)
    end
    function Player:setPlayRange(first, last)
        if self.sample and self.sample.rate > 0 then
            self.audio.range(first/self.sample.rate, last and last/self.sample.rate)
        end
    end
    function Player:setStopOnUnderrun() end -- Files are fully buffered.

    local Instrument, Track, Sequence = soundClass(), soundClass(), soundClass()
    snd.instrument, snd.track, snd.sequence = Instrument, Track, Sequence
    local function pitch(note)
        if type(note) == "number" then return note end
        local letter, accidental, octave = note:match("^([A-Ga-g])([#b]?)(%-?%d+)$")
        local natural = ({C=0,D=2,E=4,F=5,G=7,A=9,B=11})[letter:upper()]
        return 12*(tonumber(octave)+1) + natural + ({[""]=0,["#"]=1,b=-1})[accidental]
    end
    function Instrument.new(synth)
        local inst = setmetatable({voices={}, serial=0, left=1, right=1}, Instrument)
        if synth then inst:addVoice(synth) end
        return inst
    end
    function Instrument:addVoice(synth, low, high, transpose)
        local first = low and pitch(low)
        table.insert(self.voices, {synth=synth, low=first or 0, high=high and pitch(high) or first or 127,
            transpose=(transpose or 0) + (first and 60-first or 0), ends=-math.huge, order=0})
    end
    function Instrument:setVolume(left, right)
        self.left, self.right = left, right or left
        for _, v in ipairs(self.voices) do web.voiceVolume(v.synth.id, self.left, self.right) end
    end
    function Instrument:getVolume() return self.left, self.right end
    function Instrument:playMIDINote(note, velocity, length, when)
        note = pitch(note)
        when = when or snd.getCurrentTime()
        local selected
        for _, v in ipairs(self.voices) do
            if note >= v.low and note <= v.high then
                if v.ends <= when then selected = v; break end
                if not selected or v.order < selected.order then selected = v end
            end
        end
        if not selected then return end
        self.serial = self.serial + 1
        selected.order, selected.note, selected.ends = self.serial, note, when + (length or math.huge)
        local freq = 440 * 2^((note + selected.transpose - 69)/12)
        selected.synth:playNote(freq, velocity, length, when, self.left, self.right)
        return selected.synth
    end
    function Instrument:playNote(freq, ...)
        local note = type(freq) == "string" and pitch(freq) or 69+12*math.log(freq/440, 2)
        return self:playMIDINote(note, ...)
    end
    function Instrument:noteOff(note, when)
        for _, v in ipairs(self.voices) do
            if v.note == pitch(note) then v.synth:noteOff(when); v.ends = when or snd.getCurrentTime() end
        end
    end
    function Instrument:allNotesOff()
        for _, v in ipairs(self.voices) do
            v.synth:stop()
            v.note, v.ends = nil, -math.huge
        end
    end

    function Track.new() return setmetatable({notes={}, length=0, muted=false}, Track) end
    function Track:setInstrument(inst)
        if self.inst then self.inst:allNotesOff() end
        self.inst = inst and inst.id and Instrument.new(inst) or inst
    end
    function Track:getInstrument() return self.inst end
    function Track:setMuted(flag)
        self.muted = flag
        if flag and self.inst then self.inst:allNotesOff() end
    end
    function Track:getMuted() return self.muted end
    local function lowerBound(notes, step)
        local lo, hi = 1, #notes+1
        while lo < hi do
            local mid = (lo+hi)//2
            if notes[mid].step < step then lo = mid+1 else hi = mid end
        end
        return lo
    end
    function Track:addNote(step, note, length, velocity)
        if type(step) == "table" then
            local n = step
            return self:addNote(n.step, n.note, n.length, n.velocity)
        end
        local n = {step=step, note=pitch(note), length=length, velocity=velocity or 1}
        local index = #self.notes+1
        if index > 1 and self.notes[index-1].step > step then index = lowerBound(self.notes, step) end
        table.insert(self.notes, index, n)
        self.length = math.max(self.length, step+length)
    end
    function Track:getNotes(first, last)
        local out = {}
        last = last or first or math.huge
        for i = lowerBound(self.notes, first or 0), #self.notes do
            local n = self.notes[i]
            if n.step > last then break end
            out[#out+1] = {step=n.step, note=n.note, length=n.length, velocity=n.velocity}
        end
        return out
    end
    function Track:clearNotes() self.notes, self.length = {}, 0 end
    function Track:getLength() return self.length end
    function Track:getPolyphony()
        local changes = {}
        for _, n in ipairs(self.notes) do
            changes[n.step] = (changes[n.step] or 0)+1
            local finish = n.step+n.length
            changes[finish] = (changes[finish] or 0)-1
        end
        local steps = {}
        for step in pairs(changes) do steps[#steps+1] = step end
        table.sort(steps)
        local count, peak = 0, 0
        for _, step in ipairs(steps) do
            count = count+changes[step]
            peak = math.max(peak, count)
        end
        return peak
    end
    function Track:getNotesActive()
        local now, count = snd.getCurrentTime(), 0
        for _, v in ipairs(self.inst and self.inst.voices or {}) do
            if v.ends > now then count = count+1 end
        end
        return count
    end

    local running = {}
    function Sequence.new(path)
        local seq = setmetatable({tracks={}, tempos={{step=0, rate=16}}, step=0}, Sequence)
        if path then
            local midi = web.midi(path)
            if not midi then return nil, "MIDI asset not found: "..path end
            seq.tempos = midi.tempos
            for _, notes in ipairs(midi.tracks) do
                local track = seq:addTrack()
                for _, n in ipairs(notes) do track:addNote(n) end
                local inst = Instrument.new()
                for i = 1, track:getPolyphony() do inst:addVoice(snd.synth.new("sine")) end
                track:setInstrument(inst)
            end
        end
        return seq
    end
    function Sequence:addTrack(track)
        track = track or Track.new()
        self.tracks[#self.tracks+1] = track
        return track
    end
    function Sequence:getTrackCount() return #self.tracks end
    function Sequence:getTrackAtIndex(i) return self.tracks[i] end
    function Sequence:getLength()
        local length = 0
        for _, t in ipairs(self.tracks) do length = math.max(length, t.length) end
        return length
    end
    function Sequence:setTempo(rate)
        if rate > 0 then self.tempos = {{step=0, rate=rate}} end
    end
    local function tempoAt(seq, step)
        local tempos = seq.tempos
        local i = lowerBound(tempos, step)
        while tempos[i] and tempos[i].step == step do i = i+1 end
        return tempos[math.max(1,i-1)].rate, tempos[i] and tempos[i].step or math.huge
    end
    function Sequence:getTempo() return (tempoAt(self, self.step)) end
    function Sequence:getCurrentStep() return math.floor(self.step) end
    function Sequence:setLoops(first, last, count)
        if not last then first, last, count = 0, self:getLength(), first end
        self.first, self.last, self.count = first, last, count or 0
        self.remaining = self.count
    end
    function Sequence:allNotesOff()
        for _, t in ipairs(self.tracks) do if t.inst then t.inst:allNotesOff() end end
    end
    function Sequence:stop()
        local callback = running[self] and self.finish
        running[self] = nil
        self:allNotesOff()
        self.step, self.scheduled = 0, nil
        self.finish = nil
        if callback then callback(self) end
    end
    function Sequence:isPlaying() return running[self] ~= nil end
    function Sequence:play(callback)
        self.finish, self.remaining = callback, self.count
        self.scheduled = nil
        running[self] = snd.getCurrentTime()
    end
    local function duration(seq, first, last)
        local seconds = 0
        while first < last do
            local rate, boundary = tempoAt(seq, first)
            local finish = math.min(last, boundary)
            seconds, first = seconds+(finish-first)/rate, finish
        end
        return seconds
    end
    local function trigger(seq, first, last, at, now, rate)
        for _, t in ipairs(seq.tracks) do
            if t.inst and not t.muted then
                for i = lowerBound(t.notes, first), #t.notes do
                    local n = t.notes[i]
                    if n.step >= last then break end
                    local when = at+(n.step-first)/rate
                    local late = math.max(0, now-when)
                    local length = duration(seq, n.step, n.step+n.length)-late
                    if length > 0 then t.inst:playMIDINote(n.note, n.velocity, length, math.max(now,when)) end
                end
            end
        end
    end
    function Sequence:goToStep(step, play)
        self:allNotesOff()
        self.scheduled = nil
        self.step = math.max(0, math.min(step, self:getLength()))
        local now = snd.getCurrentTime()
        if running[self] then running[self] = now end
        if play then
            trigger(self, self.step, self.step+0.000001, now, now, self:getTempo())
            self.scheduled = self.step+0.000001
        end
    end
    local function schedule(seq, step, finish, at, now, rate)
        local first = math.max(step, seq.scheduled or step)
        if first < finish then
            trigger(seq, first, finish, at+(first-step)/rate, now, rate)
            seq.scheduled = finish
        end
    end
    local function loopBoundary(seq, step, length)
        if seq.last and seq.last <= length and seq.first >= 0 and seq.first < seq.last
            and step < seq.last and (seq.remaining == 0 or seq.remaining > 1) then return seq.last end
    end
    local function advance(seq, at, now)
        local length = seq:getLength()
        while running[seq] and (at < now or seq.step >= length) do
            local step = seq.step
            local loop = loopBoundary(seq, step, length)
            local rate, boundary = tempoAt(seq, step)
            boundary = math.min(boundary, loop or length)
            local elapsed = (boundary-step)/rate
            local reached = elapsed <= now-at
            local finish = reached and boundary or step+(now-at)*rate
            schedule(seq, step, finish, at, now, rate)
            seq.step = finish
            at = reached and at+elapsed or now
            if reached and loop and finish == seq.last then
                seq:allNotesOff()
                seq.step, seq.scheduled = seq.first, nil
                if seq.remaining > 0 then seq.remaining = seq.remaining-1 end
            elseif reached and finish >= length then
                seq:stop()
                return
            end
        end
        -- Queue onsets on the audio clock between animation frames. Stop at
        -- transport boundaries so a loop or finish can cancel its old voices.
        local step, deadline = seq.step, now+0.035
        local limit = loopBoundary(seq, step, length) or length
        at = now
        while step < limit and at < deadline do
            local rate, boundary = tempoAt(seq, step)
            local finish = math.min(limit, boundary, step+(deadline-at)*rate)
            if finish <= step then break end
            schedule(seq, step, finish, at, now, rate)
            at, step = at+(finish-step)/rate, finish
        end
        running[seq] = now
    end
    function updateSequences(now)
        for seq, at in pairs(running) do advance(seq, at, now) end
    end
end
