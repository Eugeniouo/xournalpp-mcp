local MAX_AGE = 15 * 60
local MAX_PNG = 8 * 1024 * 1024
local MAX_DRAFT = 512 * 1024
local current_capture
local pending_confirmation

local function bridge_path()
    local override = os.getenv("XOURNALPP_MCP_BRIDGE")
    if override and override ~= "" then return override end
    local state
    if package.config:sub(1, 1) == "\\" then
        state = os.getenv("LOCALAPPDATA")
    else
        state = os.getenv("XDG_STATE_HOME")
        if not state or state == "" then
            local home = os.getenv("HOME")
            if home then state = home .. "/.local/state" end
        end
    end
    assert(state and state ~= "", "Could not locate the MCP state folder.")
    return state .. "/xournalpp-mcp"
end

local function read_file(path, maximum)
    local file = io.open(path, "rb")
    if not file then return nil end
    local value = file:read(maximum + 1)
    file:close()
    if not value or #value > maximum then return nil end
    return value
end

local function atomic_write(path, value)
    local temporary = path .. ".tmp"
    local file = assert(io.open(temporary, "wb"), "Could not open the MCP exchange file.")
    local written = file:write(value)
    local closed = file:close()
    if not written or not closed or not os.rename(temporary, path) then
        os.remove(temporary)
        error("Could not publish the MCP exchange file.")
    end
end

local function new_id()
    local template = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx"
    return (template:gsub("[xy]", function(value)
        local digit = value == "x" and math.random(0, 15) or math.random(8, 11)
        return ("%x"):format(digit)
    end))
end

local function append_capture(path, id)
    local file = assert(io.open(path, "ab"), "Could not open the snapshot journal.")
    local written = file:write(id .. "\n")
    local closed = file:close()
    assert(written and closed, "Could not publish the current snapshot.")
end

local function last_capture(path)
    local file = io.open(path, "rb")
    if not file then return nil end
    local length = file:seek("end")
    file:seek("set", math.max(0, length - 4096))
    local tail = file:read(4096) or ""
    file:close()
    local latest
    for token in tail:gmatch("([0-9a-f-]+)\n") do
        if #token >= 36 then latest = token:sub(-36) end
    end
    return latest
end

local function escape_markup(value)
    return (value:gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;"))
end

local function to_hex(value)
    return (value:gsub(".", function(byte)
        return ("%02x"):format(byte:byte())
    end))
end

local function from_hex(value, limit)
    assert(#value <= limit * 2 and #value > 0 and #value % 2 == 0 and not value:find("[^%x]"),
        "Invalid draft text.")
    local result = value:gsub("..", function(pair) return string.char(tonumber(pair, 16)) end)
    assert(utf8.len(result) and not result:find("[%z\1-\31\127<>]"), "Invalid draft text.")
    return result
end

local function split(value)
    local fields = {}
    for field in (value .. "\t"):gmatch("(.-)\t") do fields[#fields + 1] = field end
    return fields
end

local function number(value, minimum, maximum)
    local parsed = tonumber(value)
    assert(parsed and parsed == parsed and parsed >= minimum and parsed <= maximum, "Invalid draft coordinate or size.")
    return parsed
end

local function color(value)
    assert(#value == 6 and not value:find("[^%x]"), "Invalid draft color.")
    return tonumber(value, 16)
end

local function page_state()
    local document = app.getDocumentStructure()
    local page = document.pages[document.currentPage]
    assert(page, "Open a document page first.")
    local layer = page.layers[page.currentLayer]
    return {
        path = document.xoppFilename or "",
        pdf = document.pdfBackgroundFilename or "",
        pdf_page = page.pdfBackgroundPageNo,
        page = document.currentPage,
        page_count = #document.pages,
        width = page.pageWidth,
        height = page.pageHeight,
        layer = page.currentLayer,
        layer_count = #page.layers,
        layer_name = layer and layer.name or "",
        visible = layer and layer.isVisible,
    }
end

local function render(path, state)
    local width = math.min(1600, math.floor(2200 * state.width / state.height))
    assert(width >= 32 and state.width >= 8 and state.height >= 8 and
        state.width <= 100000 and state.height <= 100000, "This page size is outside the preview range.")
    app.export({ outputFile = path, range = tostring(state.page), pngWidth = width, background = "all" })
    local png = read_file(path, MAX_PNG)
    assert(png and png:sub(1, 8) == "\137PNG\r\n\26\n", "Xournal++ could not render the shared page.")
    return png
end

local function notify(message, is_error)
    app.openDialog(escape_markup(tostring(message)),
        { "OK" }, "", is_error == true)
end

local function guarded(callback)
    local ok, message = pcall(callback)
    if not ok then notify(tostring(message):gsub("^.-:%d+: ", ""), true) end
end

local function share()
    local directory = bridge_path()
    assert(read_file(directory .. "/protocol-v1", 64) == "xournalpp-mcp\n",
        "Start the Xournal++ MCP server before sharing.")
    local id = new_id()
    local state = page_state()
    local base = directory .. "/" .. id
    local name = state.path == "" and "Untitled" or state.path:match("[^/\\]+$") or "Notebook"
    local image = render(base .. ".png", state)
    local fields = { "1", id, state.page, state.width, state.height, state.path == "" and "0" or "1", to_hex(name) }
    atomic_write(base .. ".capture", table.concat(fields, "\t") .. "\n")
    append_capture(directory .. "/snapshot.ready", id)
    current_capture = { id = id, base = base, directory = directory, state = state, name = name, image = image, time = os.time() }
    pending_confirmation = nil
    notify("Shared " .. name .. " · page " .. state.page .. ".")
end

local function parse_draft(draft, capture)
    local strokes, texts = {}, {}
    local description
    local total_points = 0
    local line_number = 0
    for line in draft:gmatch("([^\n]+)\n") do
        line_number = line_number + 1
        assert(line_number <= 161, "Draft is too large.")
        local fields = split(line)
        if line_number == 1 then
            assert(#fields == 3 and fields[1] == "1" and fields[2] == capture.id, "Draft belongs to another capture.")
            description = from_hex(fields[3], 800)
        elseif fields[1] == "stroke" then
            assert(#fields >= 7 and #fields <= 515 and (#fields - 3) % 2 == 0, "Invalid stroke.")
            local x, y = {}, {}
            for index = 4, #fields, 2 do
                x[#x + 1] = number(fields[index], 0, capture.state.width)
                y[#y + 1] = number(fields[index + 1], 0, capture.state.height)
            end
            total_points = total_points + #x
            assert(total_points <= 6000, "Draft has too many points.")
            strokes[#strokes + 1] = { x = x, y = y, tool = "pen", width = number(fields[3], 0.25, 24),
                color = color(fields[2]), lineStyle = "solid" }
        elseif fields[1] == "text" then
            assert(#fields == 6, "Invalid text label.")
            texts[#texts + 1] = {
                x = number(fields[4], 0, capture.state.width),
                y = number(fields[5], 0, capture.state.height),
                color = color(fields[2]),
                text = from_hex(fields[6], 640),
                font = { name = "Sans", size = number(fields[3], 6, 72) },
            }
        else
            error("Draft contains an unsupported operation.")
        end
    end
    assert(draft:sub(-1) == "\n" and description and #strokes + #texts > 0, "Draft is incomplete.")
    return { description = description, strokes = strokes, texts = texts }
end

local function is_current(capture)
    return os.difftime(os.time(), capture.time) <= MAX_AGE and
        last_capture(capture.directory .. "/snapshot.ready") == capture.id
end

local function unchanged(capture)
    local current = page_state()
    for key, value in pairs(capture.state) do
        if current[key] ~= value then return false end
    end
    if not current.visible then return false end
    local verification = capture.base .. ".verify.png"
    os.remove(verification)
    local ok, image = pcall(render, verification, current)
    os.remove(verification)
    return ok and image == capture.image
end

local function apply()
    local capture = current_capture
    assert(capture and is_current(capture), "Share the current page again before applying a drawing.")
    assert(capture.state.path ~= "", "Save the notebook and share the page again.")
    assert(capture.state.visible, "Select a visible drawing layer and share the page again.")
    assert(not read_file(capture.base .. ".status", 256) and not read_file(capture.base .. ".outcome", 256), "This draft was already handled. Share the page for another drawing.")
    local draft = read_file(capture.base .. ".draft", MAX_DRAFT)
    assert(draft, "No drawing is ready. Ask the assistant to prepare one.")
    local drawing = parse_draft(draft, capture)
    pending_confirmation = { capture = capture, drawing = drawing }
    local message = "Apply to " .. capture.name .. " · page " .. capture.state.page ..
        ", layer " .. capture.state.layer .. "?\n\n" .. drawing.description ..
        "\n" .. #drawing.strokes .. " stroke(s), " .. #drawing.texts .. " text label(s)."
    app.openDialog(escape_markup(message), { "Apply", "Cancel" }, "xournalppMcpConfirm", false)
end

function xournalppMcpConfirm(button)
    local confirmation = pending_confirmation
    pending_confirmation = nil
    if button ~= 1 or not confirmation then return end
    guarded(function()
        local capture = confirmation.capture
        local drawing = confirmation.drawing
        local status = capture.base .. ".status"
        assert(capture == current_capture and is_current(capture), "Share the current page again before applying.")
        local outcome = capture.base .. ".outcome"
        assert(not read_file(status, 256) and not read_file(outcome, 256), "This draft was already handled.")
        if not unchanged(capture) then
            atomic_write(outcome, "rejected\n")
            error("The page or layer changed. Share the page and request a fresh drawing.")
        end
        atomic_write(status, "applying\n")
        local ok = pcall(function()
            if #drawing.strokes > 0 then
                local refs = app.addStrokes({ strokes = drawing.strokes, allowUndoRedoAction = "grouped" })
                assert(type(refs) == "table" and #refs == #drawing.strokes, "Stroke batch was not fully applied.")
            end
            if #drawing.texts > 0 then
                local refs = app.addTexts({ texts = drawing.texts, allowUndoRedoAction = "grouped" })
                assert(type(refs) == "table" and #refs == #drawing.texts, "Text batch was not fully applied.")
            end
        end)
        atomic_write(outcome, ok and "applied\n" or "partial\n")
        if not ok then
            error("Xournal++ interrupted the drawing. Inspect the page and use Undo for any changes before sharing again.")
        end
        notify("Drawing applied. Use Edit → Undo to remove its text and stroke batches.")
    end)
end

function xournalppMcpShare() guarded(share) end
function xournalppMcpApply() guarded(apply) end

function initUi()
    app.registerUi({ menu = "Xournal++ MCP: Share current page", callback = "xournalppMcpShare" })
    app.registerUi({ menu = "Xournal++ MCP: Apply drawing", callback = "xournalppMcpApply" })
end
