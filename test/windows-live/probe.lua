-- Diagnostic plugin loaded only by the disposable Windows runner.
local dir = assert(os.getenv("MCP_PROBE_DIRECTORY"))
local function record(key, inspect)
    local ok, value = pcall(inspect)
    local f = assert(io.open(dir .. "/" .. os.getenv("MCP_PROBE_CASE") .. ".txt", "ab"))
    f:write(key, " ", tostring(ok), " ", tostring(value), "\n")
    f:close()
    if ok then return value end
end

function initUi()
    record("Lua", function() return _VERSION end)
    record("rename_over_existing", function()
        for _, name in ipairs({"source", "destination"}) do
            local f = assert(io.open(dir .. "/" .. name, "wb"))
            f:write(name)
            f:close()
        end
        local ok, message = os.rename(dir .. "/source", dir .. "/destination")
        return tostring(ok) .. ", " .. tostring(message)
    end)
    record("unicode_lua_open", function()
        local f = assert(io.open(dir .. "/測試.xopp", "rb")); f:close(); return true
    end)
    local binding = record("LuaGObject", function() return require("LuaGObject") end)
    if not binding then return end
    local glib = record("GLib", function() return assert(binding.GLib) end)
    local gio = record("Gio", function() return assert(binding.Gio) end)
    if glib then
        record("junction_is_symlink", function() return glib.file_test(dir .. "/alias", "IS_SYMLINK") end)
        record("uuid", function() return glib.uuid_string_random() end)
        record("timeout", function()
            return glib.timeout_add(0, 500, function()
                record("timer_fired", function() return true end)
                record("document_hex", function()
                    local name = assert(app.getDocumentStructure().xoppFilename)
                    return (name:gsub(".", function(c) return ("%02x"):format(c:byte()) end))
                end)
                return false
            end)
        end)
    end
    if gio then
        for _, name in ipairs({"alias", "測試.xopp"}) do
            record("gio_info_" .. name, function()
                local file = gio.File.new_for_path(dir .. "/" .. name)
                local info = file:query_info("standard::*,dos::*", "NOFOLLOW_SYMLINKS", nil)
                return tostring(info:get_is_symlink()) .. ", tag=" .. tostring(info:get_attribute_uint32("dos::reparse-point-tag"))
            end)
        end
    end
end
