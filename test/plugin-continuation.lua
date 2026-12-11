-- Run from the checkout with XOURNALPP_MCP_BRIDGE pointing to an empty test directory.
local directory = assert(os.getenv("XOURNALPP_MCP_BRIDGE"))
local function write(path, bytes)
    local file = assert(io.open(path, "wb"))
    assert(file:write(bytes))
    assert(file:close())
end
local function read(name)
    local file = assert(io.open(directory .. "/" .. name, "rb"))
    local bytes = file:read("*a")
    file:close()
    return bytes
end
local function latest()
    return assert(read("snapshot.ready"):match("([^\n]+)\n$"))
end
local path, pixels, message, callback = "", "", "", ""
local pdf = ""
local page = { pageWidth = 200, pageHeight = 300, currentLayer = 1, layers = {{ isVisible = true }} }
app = {
    getDocumentStructure = function() return { xoppFilename = path, pdfBackgroundFilename = pdf, currentPage = 1, pages = {page} } end,
    export = function(options) write(options.outputFile, "\137PNG\r\n\26\n" .. pixels) end,
    openDialog = function(text, buttons, cb) message, callback = text, cb end,
    addTexts = function(options)
        assert(options.allowUndoRedoAction == "grouped")
        pixels = pixels .. options.texts[1].text
        return {1}
    end,
    refreshPage = function() end,
}
write(directory .. "/protocol-v1", "xournalpp-mcp\n")
dofile("plugin/XournalppMcp/main.lua")
local function draft()
    write(directory .. "/" .. latest() .. ".draft", "1\t" .. latest() .. "\t41\ntext\t000000\t12\t10\t10\t41\n")
    xournalppMcpApply()
end

xournalppMcpShare()
assert(message:find("Save As"))
draft()
assert(callback == "" and pixels == "")
path = "/test/Saved.xopp"
xournalppMcpApply()
assert(callback == "" and pixels == "")
xournalppMcpShare()
local first = latest()
draft()
assert(callback == "xournalppMcpConfirm")
xournalppMcpConfirm(2) -- Cancel leaves the draft available.
assert(pixels == "" and latest() == first)
xournalppMcpApply()
xournalppMcpConfirm(1)
assert(callback == "xournalppMcpReshare" and pixels == "A" and latest() == first)
xournalppMcpReshare(2)
local second = latest()
assert(second ~= first and read(second .. ".png"):sub(-1) == "A")
assert(read(first .. ".outcome") == "applied\n")
draft()
xournalppMcpConfirm(1)
assert(pixels == "AA")
path = "/other/Saved.xopp" -- Even identical pixels and basename cannot transfer consent.
xournalppMcpReshare(2)
assert(latest() == second)

-- Recheck both the target and its pixels between preview and confirmation.
xournalppMcpShare()
draft()
pixels = "student changed page"
xournalppMcpConfirm(1)
assert(read(latest() .. ".outcome") == "rejected\n" and pixels == "student changed page")
xournalppMcpShare()
draft()
path = "/another/Saved.xopp"
xournalppMcpConfirm(1)
assert(read(latest() .. ".outcome") == "rejected\n" and pixels == "student changed page")

local function stage()
    write(directory .. "/" .. latest() .. ".draft", "1\t" .. latest() .. "\t41\ntext\t000000\t12\t10\t10\t41\n")
end
xournalppMcpShare()
for i = 1, 2 do
    local before = latest()
    stage()
    message = ""
    xournalppMcpApplyAndShare()
    assert(message == "" and latest() ~= before and read(before .. ".outcome") == "applied\n")
end
local pixels_after = pixels
stage()
page.currentLayer = 2
xournalppMcpApplyAndShare()
assert(pixels == pixels_after and read(latest() .. ".outcome") == "rejected\n")
page.currentLayer = 1
xournalppMcpShare()
draft()
local mine = latest()
-- Another window published its own capture after this window opened the dialog.
local other = "aaaaaaaa-1111-4444-8888-000000000000"
write(directory .. "/snapshot.ready", other .. "\n")
write(directory .. "/" .. other .. ".capture", "other window")
xournalppMcpStopSharing()
xournalppMcpConfirm(1)
assert(not io.open(directory .. "/" .. mine .. ".capture", "rb"))
assert(not io.open(directory .. "/" .. mine .. ".png", "rb"))
assert(pixels == pixels_after and latest() == other and read(other .. ".capture") == "other window")

-- Simulate timed callbacks, including advancing the clock without a wall-clock wait.
local token = "12345678-1234-1234-1234-123456789abc"
local dir = directory .. "/live-" .. token
assert(os.execute("mkdir '" .. dir:gsub("'", "'\\''") .. "'"))
local now, tick, symlink = os.time(), nil, nil
local clock = os.time
os.time = function() return now end
package.loaded.LuaGObject = {GLib={
    file_test=function(name, kind) return kind == "IS_REGULAR" or name == symlink end,
    timeout_add=function(_, _, callback_fn) tick = callback_fn end,
}}
local exports = 0
local export = app.export
app.export = function(opts) exports = exports + 1; export(opts) end
write(directory .. "/live-invite", token)
local function offer()
    write(dir .. "/offer", (now+900) .. "\n/test\n/test/A.xopp")
end
local sequence = 0
local function command(op)
    sequence = sequence + 1
    local id = ("%08x-1234-1234-1234-123456789abc"):format(sequence)
    write(dir .. "/command", id .. "\t" .. (now+8) .. "\t" .. op)
    assert(tick())
    return read("live-" .. token .. "/reply"):sub(38)
end
offer()
path = ""
xournalppMcpStartLive()
assert(not tick)
path = "/test/A.xopp"
xournalppMcpStartLive()
xournalppMcpConfirmLive(2)
assert(not tick)
xournalppMcpStartLive()
xournalppMcpConfirmLive(1)
assert(tick and command("read") == "ok")
local before = exports
path = "/test/B.xopp"
assert(command("read"):find("paused") and exports == before)
path = "/test/A.xopp"
symlink = "/test"
assert(command("read"):find("path changed") and exports == before)
symlink = nil
assert(command("read") == "ok")
local capture = read("live-" .. token .. "/snapshot.ready"):match("([^\n]+)\n$")
local label = "1\t" .. capture .. "\t41\ntext\t000000\t12\t10\t10\t41\n"
write(dir .. "/" .. capture .. ".draft", label)
assert(command("apply:" .. capture) == "ok")
local applied = pixels
assert(command("apply:" .. capture) ~= "ok" and pixels == applied)
assert(command("read") == "ok")
capture = read("live-" .. token .. "/snapshot.ready"):match("([^\n]+)\n$")
write(dir .. "/" .. capture .. ".draft", "1\t" .. capture .. "\t41\ntext\t000000\t12\t10\t10\t41\n")
-- Fail only publication of the reply, after the native add and outcome write.
local rename = os.rename
os.rename = function(from, to)
    if to == dir .. "/reply" then return nil end
    return rename(from, to)
end
write(dir .. "/command", "10101010-1234-1234-1234-123456789abc\t" .. (now+8) .. "\tapply:" .. capture)
assert(not tick())
os.rename = rename
assert(pixels == applied .. "A" and read("live-" .. token .. "/state") == "stopped")
assert(read("live-" .. token .. "/" .. capture .. ".outcome") == "applied\n")
assert(not io.open(dir .. "/" .. capture .. ".png", "rb"))
assert(not tick() and pixels == applied .. "A")
-- A new, independently approved grant still ends at its deadline.
token = "12345678-1234-1234-1234-123456789abd"
dir = directory .. "/live-" .. token
assert(os.execute("mkdir '" .. dir:gsub("'", "'\\''") .. "'"))
write(directory .. "/live-invite", token)
offer()
xournalppMcpStartLive()
xournalppMcpConfirmLive(1)
assert(read("live-" .. token .. "/state") == "active")
now = now+901
assert(not tick() and read("live-" .. token .. "/state") == "stopped")
now = clock()

-- A linked PDF must stay in the approved root and match the displayed grant.
token = "12345678-1234-1234-1234-123456789abe"
dir = directory .. "/live-" .. token
assert(os.execute("mkdir '" .. dir:gsub("'", "'\\''") .. "'"))
write(directory .. "/live-invite", token)
write(dir .. "/offer", "on\n/test\n/test/A.xopp")
write(dir .. "/heartbeat", tostring(now+15))
page.pageTypeFormat = ":pdf"
page.pdfBackgroundPageNo = 1
pdf = "/outside/other.pdf"
local old_tick = tick
xournalppMcpStartLive()
assert(tick == old_tick and message:find("outside the approved root"))
pdf = "/test/paper.pdf"
xournalppMcpStartLive()
assert(message:find("Linked PDF: /test/paper.pdf", 1, true))
assert(message:find("Until Stop or client disconnection", 1, true))
pdf = "/test/different.pdf"
xournalppMcpConfirmLive(1)
assert(tick == old_tick and message:find("PDF changed"))
pdf = "/test/paper.pdf"
xournalppMcpStartLive()
xournalppMcpConfirmLive(1)
assert(command("read") == "ok")
capture = read("live-" .. token .. "/snapshot.ready"):match("([^\n]+)\n$")
write(dir .. "/" .. capture .. ".draft", "1\t" .. capture .. "\t41\ntext\t000000\t12\t10\t10\t41\n")
page.pdfBackgroundPageNo = 2 -- Same image bytes, different PDF page identity.
local unchanged_pixels = pixels
assert(command("apply:" .. capture):find("Could not verify") and pixels == unchanged_pixels)
assert(read("live-" .. token .. "/" .. capture .. ".outcome") == "rejected\n")
pdf = "/test/different.pdf"
local before_pdf = exports
assert(command("read"):find("PDF changed") and exports == before_pdf)
pdf = "/test/paper.pdf"
symlink = pdf
assert(command("read"):find("path changed") and exports == before_pdf)
symlink = nil
assert(command("read") == "ok")
xournalppMcpStopLive()
assert(read("live-" .. token .. "/state") == "stopped")
os.time = clock
