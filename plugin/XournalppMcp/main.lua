local windows = package.config:sub(1, 1) == "\\"
local MAX_AGE = 15 * 60
local MAX_PNG = 8 * 1024 * 1024
local MAX_DRAFT = 512 * 1024
local MAX_PAGE_DRAFT = 4 * 1024 * 1024
local current_capture
local pending_confirmation
local pending_reshare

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

local function new_id(directory)
    -- Linux Xournal++ can start separate plugin instances with the same Lua RNG seed.
    local uuid = read_file("/proc/sys/kernel/random/uuid", 64)
    if uuid and uuid:match("^[0-9a-f-]+\n$") and #uuid == 37 then return uuid:sub(1, -2) end
    local template = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx"
    local id
    repeat
        id = template:gsub("[xy]", function(value)
            local digit = value == "x" and math.random(0, 15) or math.random(8, 11)
            return ("%x"):format(digit)
        end)
    until not read_file(directory .. "/" .. id .. ".capture", 1024)
    return id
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

local function from_hex(value, limit, multiline)
    assert(#value <= limit * 2 and #value > 0 and #value % 2 == 0 and not value:find("[^%x]"),
        "Invalid draft text.")
    local result = value:gsub("..", function(pair) return string.char(tonumber(pair, 16)) end)
    local forbidden = multiline and "[%z\1-\8\11\12\14-\31\127]" or "[%z\1-\31\127]"
    assert(utf8.len(result) and not result:find(forbidden), "Invalid draft text.")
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
        pdf_page = page.pdfBackgroundPageNo or 0,
        page_type = page.pageTypeFormat or "",
        page_config = page.pageTypeConfig or "",
        background_color = page.backgroundColor or 0,
        page = document.currentPage,
        page_count = #document.pages,
        width = page.pageWidth,
        height = page.pageHeight,
        layer = page.currentLayer,
        layer_count = #page.layers,
        layer_name = layer and layer.name or "",
        visible = layer ~= nil and layer.isVisible == true,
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

local function is_current(capture)
    return os.difftime(os.time(), capture.time) <= MAX_AGE and
        last_capture(capture.directory .. "/snapshot.ready") == capture.id
end

local function same_target(expected, current)
    for key, value in pairs(expected) do
        if current[key] ~= value then return false end
    end
    return true
end

local function capture_page(directory, previous, id)
    id = id or new_id(directory)
    local state = page_state()
    if previous then
        assert(directory == previous.directory and same_target(previous.state, state) and is_current(previous), "Share the current page manually.")
    end
    local base = directory .. "/" .. id
    local name = state.path == "" and "Untitled" or state.path:match("[^/\\]+$") or "Notebook"
    local image = render(base .. ".png", state)
    local version = read_file(directory .. "/protocol-v2", 64) == "xournalpp-mcp\n" and "2" or "1"
    local fields = { version, id, state.page, state.width, state.height, state.path == "" and "0" or "1", to_hex(name) }
    atomic_write(base .. ".capture", table.concat(fields, "\t") .. "\n")
    if previous then assert(is_current(previous), "Another capture became current. Share the page manually.") end
    append_capture(directory .. "/snapshot.ready", id)
    return { id = id, base = base, directory = directory, state = state, name = name, image = image, time = os.time() }
end

local function share(previous)
    local directory = bridge_path()
    assert(read_file(directory .. "/protocol-v1", 64) == "xournalpp-mcp\n", "Start the Xournal++ MCP server before sharing.")
    current_capture = capture_page(directory, previous)
    local state, name = current_capture.state, current_capture.name
    pending_confirmation = nil
    pending_reshare = nil
    if previous then return end
    if state.path == "" then
        notify("Shared an untitled page for preview. To apply edits, use File → Save As, then Share current page and request a fresh draft.")
    else
        notify("Shared " .. name .. " · page " .. state.page .. ".")
    end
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
                color = color(fields[2]), lineStyle = "plain", fill = -1 }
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

local function parse_page_draft(draft, capture)
    local page = { layers = {}, strokes = 0, labels = 0 }
    local total_points, line_number = 0, 0
    local layer
    for line in draft:gmatch("([^\n]+)\n") do
        line_number = line_number + 1
        local fields = split(line)
        if line_number == 1 then
            assert(#fields == 6 and fields[1] == "2" and fields[2] == capture.id, "Draft belongs to another capture.")
            page.description = from_hex(fields[3], 800)
            page.width = number(fields[4], 72, 2400)
            page.height = number(fields[5], 72, 2400)
            page.background = color(fields[6])
        elseif fields[1] == "layer" then
            assert(#fields == 2 and #page.layers < 24, "Invalid draft layer.")
            layer = { name = from_hex(fields[2], 480), batches = {} }
            page.layers[#page.layers + 1] = layer
        else
            assert(layer and page.strokes + page.labels < 6000, "Invalid draft element or too many elements.")
            local kind, item
            if fields[1] == "ink" then
                assert(#fields >= 9 and #fields <= 8197 and #fields % 2 == 1, "Invalid page stroke.")
                local fill = number(fields[4], -1, 255)
                assert(fill % 1 == 0, "Invalid fill opacity.")
                item = { x = {}, y = {}, tool = "pen", lineStyle = "plain", color = color(fields[2]),
                    width = number(fields[3], 0.0001, 100), fill = fill }
                for i = 6, #fields, 2 do
                    item.x[#item.x + 1] = number(fields[i], 0, page.width)
                    item.y[#item.y + 1] = number(fields[i + 1], 0, page.height)
                end
                if fields[5] ~= "" then
                    item.pressure = {}
                    for value in fields[5]:gmatch("%S+") do
                        item.pressure[#item.pressure + 1] = number(value, 0.0001, 100)
                    end
                    assert(#item.pressure == #item.x - 1, "Invalid page stroke pressure.")
                    -- XOPP stores widths per segment. Lua takes an extra sentinel for the final point.
                    item.pressure[#item.x] = -1
                end
                total_points = total_points + #item.x
                assert(total_points <= 200000, "Draft has too many stroke points.")
                page.strokes = page.strokes + 1
                kind = "strokes"
            else
                assert(fields[1] == "label" and #fields == 7, "Invalid page text.")
                item = { color = color(fields[2]), x = number(fields[4], 0, page.width),
                    y = number(fields[5], 0, page.height),
                    font = { name = from_hex(fields[6], 320), size = number(fields[3], 1, 200) },
                    text = from_hex(fields[7], 12000, true) }
                page.labels = page.labels + 1
                kind = "texts"
            end
            local batch = layer.batches[#layer.batches]
            if not batch or batch.kind ~= kind then
                batch = { kind = kind, items = {} }
                layer.batches[#layer.batches + 1] = batch
            end
            batch.items[#batch.items + 1] = item
        end
    end
    assert(draft:sub(-1) == "\n" and page.description and #page.layers > 0, "Page draft is incomplete.")
    return page
end

local function unchanged(capture)
    local current = page_state()
    if not same_target(capture.state, current) then return false end
    local verification = capture.base .. ".verify.png"
    os.remove(verification)
    local ok, image = pcall(render, verification, current)
    os.remove(verification)
    return ok and image == capture.image
end

local function prepare_confirmation(insert, capture)
    capture = capture or current_capture
    assert(capture and is_current(capture), "Share the current page again before applying a draft.")
    assert(capture.state.path ~= "", "This draft was prepared for an untitled page. After Save As, share the saved page and request a fresh draft.")
    assert(insert or (capture.state.layer > 0 and capture.state.visible), "Select a visible drawing layer and share the page again.")
    assert(not read_file(capture.base .. ".status", 256) and not read_file(capture.base .. ".outcome", 256), "This draft was already handled. Share the page for another edit.")
    local draft = read_file(capture.base .. ".draft", MAX_PAGE_DRAFT)
    assert(draft, "No draft is ready. Ask the assistant to prepare one.")
    local version = draft:match("^(%d+)\t")
    local edit, message
    if insert then
        assert(version == "2", "This is a drawing draft. Choose Apply drawing.")
        edit = parse_page_draft(draft, capture)
        message = "Insert page " .. (capture.state.page + 1) .. " in " .. capture.name .. "?\n\n" ..
            edit.description .. "\n" .. #edit.layers .. " content layer(s), " ..
            edit.strokes .. " stroke(s), " .. edit.labels .. " text label(s)."
    else
        assert(version == "1", "This is a page draft. Choose Insert prepared page.")
        assert(#draft <= MAX_DRAFT, "Drawing draft is too large.")
        edit = parse_draft(draft, capture)
        message = "Apply to " .. capture.name .. " · page " .. capture.state.page ..
            ", layer " .. capture.state.layer .. "?\n\n" .. edit.description ..
            "\n" .. #edit.strokes .. " stroke(s), " .. #edit.texts .. " text label(s)."
    end
    return { capture = capture, edit = edit, insert = insert }, message
end

local function confirm_draft(insert)
    local confirmation, message = prepare_confirmation(insert)
    pending_confirmation = confirmation
    app.openDialog(escape_markup(message), { insert and "Insert" or "Apply", "Cancel" }, "xournalppMcpConfirm", false)
end

local function add_batch(kind, items, undo)
    if #items == 0 then return end
    local add = kind == "strokes" and app.addStrokes or app.addTexts
    local refs = add({ [kind] = items, allowUndoRedoAction = undo })
    assert(type(refs) == "table" and #refs == #items, "An element batch was not fully applied.")
end

local function insert_page(capture, page)
    local destination = capture.state.page + 1
    app.activateAction("new-page-after")
    local state = page_state()
    assert(state.page_count == capture.state.page_count + 1 and state.page == destination
        and state.path == capture.state.path, "Xournal++ did not insert the expected page.")
    if state.width ~= page.width or state.height ~= page.height then app.setPageSize(page.width, page.height) end
    local native = app.getDocumentStructure().pages[destination]
    if native.pageTypeFormat ~= "plain" then app.changeCurrentPageBackground("plain") end

    -- Lua cannot set the native paper color without opening the color picker.
    app.setCurrentLayer(1, true)
    app.setCurrentLayerName("Paper")
    add_batch("strokes", {{
        x = { 0, page.width, page.width, 0, 0 }, y = { 0, 0, page.height, page.height, 0 },
        color = page.background, width = 0.01, tool = "pen", lineStyle = "plain", fill = 255,
    }}, "none")
    for i, layer in ipairs(page.layers) do
        app.activateAction("layer-new-above-current")
        local current = page_state()
        assert(current.page == destination and current.layer_count == i + 1, "Xournal++ did not add the expected layer.")
        app.setCurrentLayer(i + 1, true)
        app.setCurrentLayerName(layer.name)
        for _, batch in ipairs(layer.batches) do
            add_batch(batch.kind, batch.items, "none")
        end
    end
    app.refreshPage()
end

local function apply_confirmation(confirmation, share_after, check_live)
    local capture = confirmation.capture
    local edit = confirmation.edit
    local status = capture.base .. ".status"
    assert((check_live or capture == current_capture) and is_current(capture), "Share the current page again before applying.")
    local outcome = capture.base .. ".outcome"
    assert(not read_file(status, 256) and not read_file(outcome, 256), "This draft was already handled.")
    if not unchanged(capture) then
        atomic_write(outcome, "rejected\n")
        error("Could not verify the shared page or layer. Share the page again and request a fresh draft.")
    end
    if check_live then
        check_live()
        assert(same_target(capture.state, page_state()), "Target changed. Read the live page again.")
    end
    atomic_write(status, "applying\n")
    local ok = pcall(function()
        if confirmation.insert then
            insert_page(capture, edit)
        else
            add_batch("strokes", edit.strokes, "grouped")
            add_batch("texts", edit.texts, "grouped")
            app.refreshPage()
        end
    end)
    atomic_write(outcome, ok and "applied\n" or "partial\n")
    if not ok then
        error("Xournal++ interrupted the edit. Inspect the page and use Undo for any changes before sharing again.")
    end
    if check_live then return end
    if confirmation.insert then
        notify("Page inserted. Xournal++ records page and layer changes as separate Undo steps.")
    elseif share_after then
        share(capture)
    else
        pending_reshare = capture
        app.openDialog("Drawing applied. Share the updated page for another edit? You can use Edit → Undo.",
            { "Done", "Share updated page" }, "xournalppMcpReshare", false)
    end
end

function xournalppMcpConfirm(button)
    local confirmation = pending_confirmation
    pending_confirmation = nil
    if button == 1 and confirmation then guarded(function() apply_confirmation(confirmation, false) end) end
end

function xournalppMcpApplyAndShare()
    guarded(function()
        pending_confirmation = nil
        local confirmation = prepare_confirmation(false)
        apply_confirmation(confirmation, true)
    end)
end

function xournalppMcpReshare(button)
    local capture = pending_reshare
    pending_reshare = nil
    if button == 2 and capture and capture == current_capture then
        guarded(function() share(capture) end)
    end
end

function xournalppMcpStopSharing()
    guarded(function()
        local capture = current_capture
        if not capture then return end
        -- Revocation is local to this window. Never replace the shared journal:
        -- another editor may already have published a different capture.
        assert(os.remove(capture.base .. ".capture"), "Could not revoke the shared capture.")
        current_capture, pending_confirmation, pending_reshare = nil, nil, nil
        assert(os.remove(capture.base .. ".png"), "Sharing stopped, but the cached PNG could not be removed.")
    end)
end

-- The MCP connection owns the private exchange directory. Only an editor click
-- can claim its offer. Manual Share and browser drafts use a different bridge.
local live, offered
local function live_glib()
    local ok, glib = pcall(function()
        local api = require("LuaGObject").GLib
        assert(api.timeout_add and api.file_test)
        return api
    end)
    if ok then return glib end
end

local function runtime_hint()
    if windows then return "The editor could not load its LuaGObject runtime. Use the official Windows x64 package or Share current page." end
    return "LuaGObject is unavailable for " .. _VERSION ..
        ". On Linux, the Xournal++ Flathub package bundles it. Use the Linux archive installer with --flatpak. Manual sharing is available."
end

-- Lua's Windows rename cannot replace an existing reply or state. GIO
-- moves the sibling temporary file on the same volume without a copy fallback.
local function live_message(s, name, value)
    local path = s.dir .. "/" .. name
    if not windows then return atomic_write(path, value) end
    local temporary = path .. ".tmp"
    local f = assert(io.open(temporary, "wb"))
    local written = f:write(value)
    local closed = f:close()
    assert(written and closed, "Could not write live message.")
    local src = s.gio.File.new_for_path(temporary)
    local dest = s.gio.File.new_for_path(path)
    assert(src:move(dest, {"OVERWRITE", "NO_FALLBACK_FOR_MOVE"}, nil, nil), "Could not publish live message.")
end

local function client_alive(s)
    if s.expires then return os.time() < s.expires end
    local deadline = tonumber(read_file(s.dir .. "/heartbeat", 11))
    local now = os.time()
    if deadline and now < deadline and deadline <= now + 15 then
        s.aliveUntil = deadline
    end
    -- A Windows atomic replacement may briefly contend with a reader. A
    -- previously observed heartbeat is valid only until its own deadline.
    return s.aliveUntil and now < s.aliveUntil and s.aliveUntil <= now + 15
end

local function live_offer()
    local token = read_file(bridge_path() .. "/live-invite", 36)
    assert(token and #token == 36 and token:match("^[a-f0-9%-]+$"), "Ask your local MCP client to request live editing for this notebook first.")
    local dir = bridge_path() .. "/live-" .. token
    local offer = read_file(dir .. "/offer", 8192) or ""
    local mode, root, file = offer:match("^([^\n]+)\n([^\n]+)\n([^\n]+)$")
    local expires = tonumber(mode)
    assert(mode == "on" or (expires and os.time() < expires and expires <= os.time()+900), "Request a fresh live grant.")
    local sep = windows and "\\" or "/"
    assert(windows and root:match("^%a:\\") or not windows and root:sub(1,1) == "/", "Invalid grant root.")
    local prefix = root:sub(-1) == sep and root or root .. sep
    assert(file:sub(1,#prefix) == prefix and #file > #prefix, "File outside configured root.")
    local glib = assert(live_glib(), runtime_hint())
    local s = { dir=dir, root=root, file=file, expires=expires, glib=glib, gio=windows and require("LuaGObject").Gio }
    assert(client_alive(s), "The client disconnected. Request live editing again.")
    return s
end

local function check_live_path(s, file)
    local sep = windows and "\\" or "/"
    local prefix = s.root:sub(-1) == sep and s.root or s.root .. sep
    assert(file:sub(1, #prefix) == prefix and #file > #prefix and
        not file:find("[%z\1-\31\127]"), "Live file or PDF is outside the approved root.")
    if windows then
        local component_path = file:sub(1, 2)
        for component in file:sub(4):gmatch("[^\\]+") do
            assert(not component:find('[:/<>|?*"]') and not component:match("[. ]$"), "Invalid authorized path.")
            component_path = component_path .. "\\" .. component
            local info = assert(s.gio.File.new_for_path(component_path):query_info(
                "standard::is-symlink,dos::reparse-point-tag", "NOFOLLOW_SYMLINKS", nil))
            assert(not info:get_is_symlink() and info:get_attribute_uint32("dos::reparse-point-tag") == 0, "Authorized path changed.")
        end
    else
        local component_path = ""
        for component in file:gmatch("[^/]+") do
            component_path = component_path .. "/" .. component
            assert(component ~= "." and component ~= ".." and not s.glib.file_test(component_path, "IS_SYMLINK"), "Authorized path changed.")
        end
    end
    assert(s.glib.file_test(file, "IS_REGULAR"), "Authorized file or PDF unavailable.")
end

local function target(s)
    assert(client_alive(s), "Live editing stopped or expired.")
    local state = page_state()
    assert(state.path == s.file, "Live editing paused. Return to the authorized saved file.")
    check_live_path(s, state.path)
    assert(state.visible and state.layer > 0, "Select a visible drawing layer of the authorized notebook.")
    assert(state.page_type ~= ":image", "Image backgrounds require manual sharing.")
    if s.pdf ~= nil then
        assert(state.pdf == s.pdf, "Live editing paused. The notebook PDF changed. Request a new grant.")
    end
    if state.pdf ~= "" then check_live_path(s, state.pdf) end
    if state.page_type == ":pdf" then
        assert(state.pdf ~= "" and state.pdf_page > 0, "Could not verify the PDF background. Use manual sharing.")
    end
    return state
end

local function clear_capture(s, keep_result)
    if not s.capture then return end
    for _, suffix in ipairs({".capture",".png",".draft",".status",".outcome"}) do
        if not keep_result or (suffix ~= ".status" and suffix ~= ".outcome") then
            os.remove(s.capture.base .. suffix)
        end
    end
    s.capture = nil
end

local function end_live(s)
    live = nil
    -- A native edit may be complete while its acknowledgement is still in flight.
    clear_capture(s, true)
    if read_file(s.dir .. "/state", 32) then live_message(s, "state", "stopped") end
end

local function live_tick(s)
    if live ~= s then return false end
    if not client_alive(s) or read_file(s.dir .. "/state", 32) ~= "active" then
        end_live(s)
        return false
    end
    local cmd = read_file(s.dir .. "/command", 256)
    if not cmd then return true end
    local id, deadline, op = cmd:match("^([a-f0-9%-]+)\t(%d+)\t([^\t]+)$")
    if not id or #id ~= 36 or id == s.last then return true end
    s.last = id
    local function check()
        assert(live == s and os.time() < tonumber(deadline) and read_file(s.dir .. "/state",32) == "active", "Live request expired or stopped.")
        target(s)
    end
    local ok, err = pcall(function()
        check()
        if op == "read" then
            clear_capture(s)
            s.capture = capture_page(s.dir, nil, windows and s.glib.uuid_string_random() or nil)
            check()
        else
            assert(s.capture and op == "apply:" .. s.capture.id, "Read the live page again.")
            local confirmation = prepare_confirmation(false, s.capture)
            apply_confirmation(confirmation, false, check)
        end
    end)
    if read_file(s.dir .. "/state", 32) then
        live_message(s, "reply", id .. "\t" .. (ok and "ok" or tostring(err):gsub("^.-:%d+: ", "")))
    end
    return true
end

function xournalppMcpStartLive()
    guarded(function()
        assert(not live, "A live grant is active in this window. Choose Stop live editing first.")
        local s = live_offer()
        local state = target(s)
        s.pdf = state.pdf
        offered = s
        app.openDialog(escape_markup("Allow automatic page reads and native drawings for this file only?\n" .. s.file ..
            (s.pdf ~= "" and "\nLinked PDF: " .. s.pdf or "") ..
            "\nRoot: " .. s.root .. (s.expires and "\nUntil " .. os.date("%H:%M:%S", s.expires) or "\nUntil Stop or client disconnection") ..
            ". Other files are paused. Reopening this file resumes access. Stop live editing ends the grant. Use Undo for changes."),
            {"Start live editing", "Cancel"}, "xournalppMcpConfirmLive", false)
    end)
end

function xournalppMcpConfirmLive(button)
    local s = offered
    offered = nil
    if button ~= 1 or not s then return end
    guarded(function()
        assert(not live and live_offer().dir == s.dir, "Request changed. Start again.")
        target(s)
        assert(os.rename(s.dir .. "/offer", s.dir .. "/claimed"), "This grant was already claimed.")
        live_message(s, "state", "active")
        live = s
        s.glib.timeout_add(0, 200, function()
            local ok, again = pcall(live_tick, s)
            if not ok then pcall(end_live, s) end
            return ok and again or false
        end)
    end)
end

function xournalppMcpStopLive()
    offered = nil
    if live then guarded(function() end_live(live) end) end
end

function xournalppMcpLiveStatus()
    guarded(function()
        local s = live
        if not s then
            local message = "Live editing is off."
            if package.config:sub(1, 1) == "\\" then
                message = message .. " Live sessions require the bundled LuaGObject runtime and a private local bridge with an ASCII path. Use Share current page for manual editing."
            else
                message = message .. "\n" .. (live_glib() and "LuaGObject is available for " .. _VERSION .. "." or runtime_hint())
            end
            notify(message)
            return
        end
        local active = pcall(target,s)
        notify((active and "Active: " or "Paused: ") .. s.file .. (s.expires and "\nExpires " .. os.date("%H:%M:%S",s.expires) or "\nUntil Stop or client disconnection"))
    end)
end

function xournalppMcpShare() guarded(share) end
function xournalppMcpApply() guarded(function() confirm_draft(false) end) end
function xournalppMcpInsert() guarded(function() confirm_draft(true) end) end

function initUi()
    app.registerUi({ menu = "Xournal++ MCP: Start live editing", callback = "xournalppMcpStartLive" })
    app.registerUi({ menu = "Xournal++ MCP: Live editing status", callback = "xournalppMcpLiveStatus" })
    app.registerUi({ menu = "Xournal++ MCP: Stop live editing", callback = "xournalppMcpStopLive" })
    app.registerUi({ menu = "Xournal++ MCP: Share current page", callback = "xournalppMcpShare" })
    app.registerUi({ menu = "Xournal++ MCP: Apply drawing", callback = "xournalppMcpApply" })
    app.registerUi({ menu = "Xournal++ MCP: Apply drawing and share updated page", callback = "xournalppMcpApplyAndShare" })
    app.registerUi({ menu = "Xournal++ MCP: Stop sharing", callback = "xournalppMcpStopSharing" })
    app.registerUi({ menu = "Xournal++ MCP: Insert prepared page", callback = "xournalppMcpInsert" })
end
