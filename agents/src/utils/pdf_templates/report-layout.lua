-- Present existing report facts; never synthesize values or conclusions.
-- Work on body blocks only, leaving cover metadata, code and math intact.
local terms = {
  '净资产收益率', '总资产收益率', '净利润率', '毛利率', '净利率',
  '市盈率', '市净率', '股息收益率', '股息率', '资产负债率',
  '经营现金流', '自由现金流', '利息保障倍数', '总资产周转率',
  '每股收益', '净利润', '营业收入', '支撑位', '阻力位', '布林带',
  'ROE', 'ROA', 'EPS', 'P/E', 'P/B', 'PE', 'PB', 'RSI', 'MACD',
  'MA250', 'MA120', 'MA60', 'MA30', 'MA20', 'MA10', 'MA5', 'DCF', 'EBITDA'
}
local units = {'万亿元', '千亿元', '亿元', '万元', '亿股', '万股', '元', '倍', '次', '%', '％'}
local number_pattern = '%d[%d,]*%.?%d*'
local range_separators = {'-', '–', '—', '~', '～', '至'}

local function word_byte(c)
  return c ~= '' and c:match('[A-Za-z0-9_]') ~= nil
end

local function next_match(text, start)
  local best_start, best_end
  local function consider(a, b)
    if a and (not best_start or a < best_start or (a == best_start and b > best_end)) then
      best_start, best_end = a, b
    end
  end
  for _, term in ipairs(terms) do
    local from = start
    while true do
      local a, b = text:find(term, from, true)
      if not a then break end
      local ascii = term:match('^[A-Za-z]') ~= nil
      if not ascii or (not word_byte(text:sub(a - 1, a - 1)) and not word_byte(text:sub(b + 1, b + 1))) then
        consider(a, b)
        break
      end
      from = b + 1
    end
  end
  for _, unit in ipairs(units) do
    local from = start
    while true do
      local a, b = text:find('%d[%d,]*%.?%d*' .. unit:gsub('%%', '%%%%'), from)
      if not a then break end
      -- Do not pick the tail of a decimal or identifier; dates have no units.
      if not word_byte(text:sub(a - 1, a - 1)) and text:sub(a - 1, a - 1) ~= '.' then
        consider(a, b)
        break
      end
      from = b + 1
    end
  end
  for _, separator in ipairs(range_separators) do
    for _, unit in ipairs(units) do
      local pattern = number_pattern .. separator:gsub('([%-])', '%%%1') .. number_pattern .. unit:gsub('%%', '%%%%')
      local a, b = text:find(pattern, start)
      if a and not word_byte(text:sub(a - 1, a - 1)) and text:sub(a - 1, a - 1) ~= '.' then consider(a, b) end
    end
  end
  return best_start, best_end
end

local function spaced_ranges(inlines)
  local out, i = pandoc.List(), 1
  while i <= #inlines do
    local first, j = inlines[i], i + 1
    local number_start = first.t == 'Str' and first.text:find(number_pattern .. '$')
    if number_start and not word_byte(first.text:sub(number_start - 1, number_start - 1)) and first.text:sub(number_start - 1, number_start - 1) ~= '.' then
      if inlines[j] and inlines[j].t == 'Space' then j = j + 1 end
      local separator = inlines[j]
      local is_separator = false
      for _, mark in ipairs(range_separators) do
        if separator and separator.t == 'Str' and separator.text == mark then is_separator = true end
      end
      if is_separator then
        j = j + 1
        if inlines[j] and inlines[j].t == 'Space' then j = j + 1 end
        local last = inlines[j]
        if last and last.t == 'Str' then
          local ending
          for _, unit in ipairs(units) do
            local _, b = last.text:find('^' .. number_pattern .. unit:gsub('%%', '%%%%'))
            if b and (not ending or b > ending) then ending = b end
          end
          if ending then
            local range = pandoc.Inlines({})
            if number_start > 1 then out:insert(pandoc.Str(first.text:sub(1, number_start - 1))) end
            range:insert(pandoc.Str(first.text:sub(number_start)))
            for k = i + 1, j - 1 do range:insert(inlines[k]) end
            range:insert(pandoc.Str(last.text:sub(1, ending)))
            out:insert(pandoc.Strong(range))
            if ending < #last.text then out:insert(pandoc.Str(last.text:sub(ending + 1))) end
            i = j + 1
          else out:insert(first); i = i + 1 end
        else out:insert(first); i = i + 1 end
      else out:insert(first); i = i + 1 end
    else out:insert(first); i = i + 1 end
  end
  return out
end

local function emphasize(str)
  -- A bare URL may be represented as Str rather than Link in old Markdown.
  if str.text:match('^https?://') or str.text:match('^www%.') then return nil end
  local out, cursor = pandoc.List(), 1
  while cursor <= #str.text do
    local a, b = next_match(str.text, cursor)
    if not a then
      out:insert(pandoc.Str(str.text:sub(cursor)))
      break
    end
    if a > cursor then out:insert(pandoc.Str(str.text:sub(cursor, a - 1))) end
    out:insert(pandoc.Strong({pandoc.Str(str.text:sub(a, b))}))
    cursor = b + 1
  end
  return out, false
end

local function labeled_table(list)
  local rows = {}
  for _, item in ipairs(list.content) do
    if #item ~= 1 or (item[1].t ~= 'Plain' and item[1].t ~= 'Para') then return nil end
    local inline = item[1].content
    if #inline < 2 or inline[1].t ~= 'Strong' then return nil end
    local label_inlines = pandoc.Inlines(inline[1].content)
    -- Old reports may prefix an already descriptive row name with 观察项.
    local first = label_inlines[1]
    if first and first.t == 'Str' then
      local cleaned = first.text:gsub('^观察项：%s*', ''):gsub('^观察项:%s*', '')
      if cleaned == '' then label_inlines:remove(1)
      else label_inlines[1] = pandoc.Str(cleaned) end
      while #label_inlines > 0 and label_inlines[1].t == 'Space' do label_inlines:remove(1) end
    end
    local label = pandoc.utils.stringify(label_inlines)
    local value = pandoc.List()
    for i = 2, #inline do value:insert(inline[i]) end
    while #value > 0 and value[1].t == 'Space' do value:remove(1) end
    local colon = label:match('：$') or label:match(':$')
    if colon then
      local last = label_inlines[#label_inlines]
      -- Retain links, math, code and notes in labels. Only strip a text colon.
      if not last or last.t ~= 'Str' then return nil end
      local text = last.text:sub(1, #last.text - #colon)
      if text == '' then label_inlines:remove(#label_inlines)
      else label_inlines[#label_inlines] = pandoc.Str(text) end
    elseif #value > 0 and value[1].t == 'Str' then
      local text = value[1].text
      local prefix = text:match('^：') or text:match('^:')
      if not prefix then return nil end
      if #text == #prefix then value:remove(1) else value[1] = pandoc.Str(text:sub(#prefix + 1)) end
    else
      return nil
    end
    while #value > 0 and value[1].t == 'Space' do value:remove(1) end
    if #label_inlines == 0 or #value == 0 then return nil end
    rows[#rows + 1] = {
      {pandoc.Plain({pandoc.Strong(label_inlines)})}, {pandoc.Plain(value)}
    }
  end
  if #rows == 0 then return nil end
  return pandoc.utils.from_simple_table(pandoc.SimpleTable(
    {}, {pandoc.AlignLeft, pandoc.AlignLeft}, {0.27, 0.73},
    {{pandoc.Plain({pandoc.Str('观察项')})}, {pandoc.Plain({pandoc.Str('数据与解读')})}}, rows
  ))
end

local function panel(block, environment)
  local result = pandoc.List({pandoc.RawBlock('typst', '#' .. environment .. '[')})
  -- Use the summary quote as the panel content, rather than nesting two frames.
  if block.t == 'BlockQuote' then result:extend(block.content) else result:insert(block) end
  result:insert(pandoc.RawBlock('typst', ']'))
  return result
end

local safe_math_commands = {}
for _, cmd in ipairs({
  'times', 'div', 'cdot', 'pm', 'mp', 'ast', 'star', 'circ', 'bullet',
  'oplus', 'otimes', 'leq', 'le', 'geq', 'ge', 'neq', 'ne', 'approx',
  'equiv', 'sim', 'simeq', 'cong', 'propto', 'll', 'gg',
  'subset', 'supset', 'subseteq', 'supseteq', 'in', 'notin', 'ni',
  'emptyset', 'varnothing', 'forall', 'exists', 'nexists', 'neg', 'lnot',
  'land', 'lor', 'implies', 'iff', 'to', 'rightarrow', 'leftarrow',
  'leftrightarrow', 'Rightarrow', 'Leftarrow', 'Leftrightarrow',
  'uparrow', 'downarrow', 'infty', 'partial', 'nabla',
  'sum', 'prod', 'coprod', 'int', 'iint', 'iiint', 'oint',
  'lim', 'limsup', 'liminf', 'sup', 'inf', 'max', 'min',
  'arg', 'det', 'dim', 'exp', 'log', 'ln', 'lg',
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan',
  'sinh', 'cosh', 'tanh', 'Pr', 'gcd', 'deg', 'mod', 'bmod', 'pmod',
  'frac', 'dfrac', 'tfrac', 'cfrac', 'sqrt', 'binom', 'tbinom', 'dbinom',
  'left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr',
  'overline', 'underline', 'overbrace', 'underbrace', 'hat', 'widehat',
  'tilde', 'widetilde', 'bar', 'vec', 'dot', 'ddot', 'check', 'acute', 'grave', 'breve',
  'quad', 'qquad', 'enspace', 'thinspace', 'negthinspace',
  'dots', 'ldots', 'cdots', 'vdots', 'ddots',
  'text', 'textbf', 'textit', 'textrm', 'textsf', 'texttt',
  'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathtt', 'mathcal', 'mathbb',
  'boldsymbol', 'bm', 'operatorname',
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta',
  'theta', 'vartheta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi',
  'pi', 'varpi', 'rho', 'varrho', 'sigma', 'varsigma', 'tau', 'upsilon',
  'phi', 'varphi', 'chi', 'psi', 'omega',
  'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon', 'Phi', 'Psi', 'Omega',
  'begin', 'end',
}) do
  safe_math_commands[cmd] = true
end

local safe_math_escapes = {
  ['\\'] = true, ['%'] = true, ['$'] = true, ['&'] = true, ['_'] = true,
  ['{'] = true, ['}'] = true, ['#'] = true, [','] = true, [';'] = true,
  ['!'] = true, [':'] = true, [' '] = true, ['|'] = true,
}

local safe_math_envs = {
  aligned = true, align = true, ['align*'] = true, cases = true,
  matrix = true, pmatrix = true, bmatrix = true, Bmatrix = true,
  vmatrix = true, Vmatrix = true, gather = true, gathered = true, split = true,
}

local function is_safe_math(text)
  if type(text) ~= 'string' then return false end
  if text:find('%^%^', 1, true) then return false end
  for b = 1, #text do
    local code = text:byte(b)
    if (code < 32 and code ~= 9 and code ~= 10 and code ~= 13) or code == 127 then
      return false
    end
  end
  local i, n, depth = 1, #text, 0
  while i <= n do
    local ch = text:sub(i, i)
    if ch == '\\' then
      if i == n then return false end
      local next_ch = text:sub(i + 1, i + 1)
      if next_ch:match('[A-Za-z]') then
        local cmd = text:sub(i + 1):match('^[A-Za-z]+')
        if not safe_math_commands[cmd] then return false end
        i = i + 1 + #cmd
        if cmd == 'begin' or cmd == 'end' then
          local env = text:sub(i):match('^[ \t]*{([A-Za-z]+%*?)}')
          if not env or not safe_math_envs[env] then return false end
        end
      else
        if not safe_math_escapes[next_ch] then return false end
        i = i + 2
      end
    else
      if ch == '$' or ch == '%' or ch == '#' then return false end
      if ch == '{' then
        depth = depth + 1
      elseif ch == '}' then
        depth = depth - 1
        if depth < 0 then return false end
      end
      i = i + 1
    end
  end
  return depth == 0
end

local function math_to_literal(el)
  local delim = el.mathtype == 'DisplayMath' and '$$' or '$'
  return pandoc.Str(delim .. el.text .. delim)
end

local function is_safe_link_target(target)
  if type(target) ~= 'string' then return false end
  local lower = target:lower()
  return lower:match('^https?://') ~= nil or lower:match('^mailto:') ~= nil or lower:match('^#') ~= nil
end

local function strip_typst_attrs(attr)
  if not attr or not attr.attributes then return attr end
  local cleaned = {}
  local changed = false
  for k, v in pairs(attr.attributes) do
    if type(k) == 'string' and k:lower():match('^typst:') then
      changed = true
    else
      cleaned[k] = v
    end
  end
  if not changed then return attr end
  return pandoc.Attr(attr.identifier, attr.classes, cleaned)
end

local function strip_rows_typst_attrs(rows)
  if not rows then return end
  for _, row in ipairs(rows) do
    row.attr = strip_typst_attrs(row.attr)
    if row.cells then
      for _, cell in ipairs(row.cells) do
        cell.attr = strip_typst_attrs(cell.attr)
      end
    end
  end
end

local function sanitize_attr_element(el)
  el.attr = strip_typst_attrs(el.attr)
  return el
end

local function sanitize_table_attrs(el)
  el.attr = strip_typst_attrs(el.attr)
  if el.head then
    el.head.attr = strip_typst_attrs(el.head.attr)
    strip_rows_typst_attrs(el.head.rows)
  end
  if el.bodies then
    for _, body in ipairs(el.bodies) do
      body.attr = strip_typst_attrs(body.attr)
      strip_rows_typst_attrs(body.head)
      strip_rows_typst_attrs(body.body)
    end
  end
  if el.foot then
    el.foot.attr = strip_typst_attrs(el.foot.attr)
    strip_rows_typst_attrs(el.foot.rows)
  end
  return el
end

local body_sanitizer = {
  Image = function(el) return el.caption end,
  RawInline = function(el) return pandoc.Str(el.text) end,
  RawBlock = function(el) return pandoc.CodeBlock(el.text) end,
  Span = sanitize_attr_element,
  Div = sanitize_attr_element,
  Header = sanitize_attr_element,
  Code = sanitize_attr_element,
  CodeBlock = sanitize_attr_element,
  Figure = sanitize_attr_element,
  Table = sanitize_table_attrs,
  Link = function(el)
    if is_safe_link_target(el.target) then
      el.attr = strip_typst_attrs(el.attr)
      return el
    end
    return el.content
  end,
  Math = function(el)
    if is_safe_math(el.text) then return nil end
    return math_to_literal(el)
  end,
}

local meta_sanitizer = {
  Image = function(el) return el.caption end,
  RawInline = function(el) return pandoc.Str(el.text) end,
  RawBlock = function(el) return pandoc.CodeBlock(el.text) end,
  Span = sanitize_attr_element,
  Div = sanitize_attr_element,
  Header = sanitize_attr_element,
  Code = sanitize_attr_element,
  CodeBlock = sanitize_attr_element,
  Figure = sanitize_attr_element,
  Table = sanitize_table_attrs,
  Link = function(el)
    if is_safe_link_target(el.target) then
      el.attr = strip_typst_attrs(el.attr)
      return el
    end
    return el.content
  end,
  Math = math_to_literal,
}

local function sanitize_meta(value)
  local kind = pandoc.utils.type(value)
  if kind == 'Inlines' then
    return pandoc.MetaInlines(value:walk(meta_sanitizer))
  elseif kind == 'Blocks' then
    return pandoc.MetaBlocks(pandoc.Div(value):walk(meta_sanitizer).content)
  elseif kind == 'List' then
    local out = pandoc.List()
    for _, item in ipairs(value) do
      out:insert(sanitize_meta(item))
    end
    return out
  elseif kind == 'table' then
    local out = {}
    for k, v in pairs(value) do
      out[k] = sanitize_meta(v)
    end
    return out
  end
  return value
end

function Pandoc(doc)
  for k, v in pairs(doc.meta) do
    doc.meta[k] = sanitize_meta(v)
  end
  doc.blocks = pandoc.Div(doc.blocks):walk(body_sanitizer).content
  local blocks, section, summary_done = pandoc.List(), '', false
  local executive_open = false
  local level
  -- The converter removes the report title, but retain headings in standalone use.
  for _, block in ipairs(doc.blocks) do
    if block.t == 'Header' and (not level or block.level < level) then level = block.level end
  end
  for _, block in ipairs(doc.blocks) do
    if block.t == 'Header' and block.level == level then
      if executive_open then
        blocks:insert(pandoc.RawBlock('typst', ']'))
        executive_open = false
      end
      section = pandoc.utils.stringify(block)
      if section == '一页摘要' then
        block.content = pandoc.Inlines({pandoc.Str('摘要')})
        block.identifier = '摘要'
        section = '摘要'
      end
      summary_done = false
      if section == '摘要' then
        blocks:insert(pandoc.RawBlock('typst', '#finex-executive-page['))
        executive_open = true
      end
    end
    local is_summary = section:find('摘要', 1, true) ~= nil
    local is_risk = section:find('风险', 1, true) ~= nil
    if is_risk and block.t == 'Header' and block.level == level then
      blocks:insert(pandoc.RawBlock('typst', '#finex-needspace(10em)'))
    end
    local is_table_section = section:find('基本面', 1, true) or section:find('估值', 1, true) or section:find('投资建议', 1, true)
    if block.t == 'BulletList' and is_table_section then block = labeled_table(block) or block end
    -- Never put a longtable, figure or raw content inside a breakable frame.
    local summary_safe = block.t == 'Para' or (block.t == 'BlockQuote' and #block.content == 1 and block.content[1].t == 'Para')
    if is_summary and not summary_done and summary_safe and (not executive_open or block.t == 'BlockQuote') then
      blocks:extend(panel(block, 'finex-summary'))
      summary_done = true
    elseif is_risk and (block.t == 'Para' or block.t == 'BulletList' or block.t == 'OrderedList') then
      local has_table = false
      pandoc.Div({block}):walk({Table = function() has_table = true end})
      if has_table then blocks:insert(block) else blocks:extend(panel(block, 'finex-risk')) end
    else
      blocks:insert(block)
    end
  end
  if executive_open then blocks:insert(pandoc.RawBlock('typst', ']')) end
  doc.blocks = pandoc.Div(blocks):walk({
    traverse = 'topdown',
    Strong = function(el) return el, false end,
    Header = function(el) return el, false end,
    Code = function(el) return el, false end,
    CodeBlock = function(el) return el, false end,
    Math = function(el) return el, false end,
    Inlines = spaced_ranges,
    Str = emphasize
  }).content
  return doc
end
