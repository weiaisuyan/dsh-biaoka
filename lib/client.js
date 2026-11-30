window.__ModuleLoader__.load({
	id: "dsh-biaoka",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const react = require("react");
		const reactDom = require("react-dom");
		const h = react.createElement;
		const useState = react.useState;
		const useEffect = react.useEffect;
		const useMemo = react.useMemo;
		const useRef = react.useRef;

		const API = "/biaoka/api";
		const STYLE_ID = "dsh-biaoka-style";
		const TAB_ID = "dsh-biaoka";
		const TAB_KIND = "biaoka";
		// 支持卡片记号 [[标题｜a_id]]（旧 [[a_id]] 也认）和消息引用 [[引用：标题｜m_<messageId>]]
		const TOKEN_RE = /\[\[(?:([^\]\n]{1,80})[|｜])?((?:a_[a-z0-9]{6,12})|(?:m_[A-Za-z0-9_-]{1,80}))\]\]/g;
		const AUTO_PARENT_KEY = "biaoka.autoParent";
		// 各入口的显示开关（设置页可改）
		const ENTRY_HEADER_KEY = "biaoka.entry.header";
		const ENTRY_PAGE_KEY = "biaoka.entry.page";
		const ENTRY_FLOAT_KEY = "biaoka.entry.float";
		const ENTRY_STRIP_KEY = "biaoka.entry.strip";
		const ENTRY_NAV_KEY = "biaoka.entry.nav";
		const ENTRY_MARK_KEY = "biaoka.entry.mark";
		// 会话头部的「标卡」页签（和 对话 / 轨迹 并排）
		const ENTRY_VIEW_KEY = "biaoka.entry.view";
		const MARK_RAIL_KEY = "biaoka.markRail";
		const MARK_REFS_KEY = "biaoka.markRefs";
		// 输入框 @ 菜单里是否显示「标卡」分组；默认关，引用 chip 本身不受影响
		const REF_MENU_KEY = "biaoka.refMenu";
		// 会话区悬浮条：停靠方向 + 一次露出几张
		const STRIP_ALIGN_KEY = "biaoka.strip.align";
		const STRIP_COUNT_KEY = "biaoka.strip.count";
		// 拖边框后的无级宽度（px）；没有值时按「一次显示 N 张」算
		const STRIP_W_KEY = "biaoka.strip.width";
		// 手动拖过左右边框后记下的自定义左位置（0–1，相对可用宽度）
		const STRIP_X_KEY = "biaoka.strip.x";
		const STRIP_CARD_W = 140;
		const STRIP_CARD_GAP = 6;
		const STRIP_PAD_W = 20;     // 左右内边距
		const STRIP_MIN_W = 320;
		const STRIP_MAX_W = 960;
		const STRIP_H = 116;        // 两行（标题行 + 卡片行）的大致高度，用于上半区夹紧
		const STRIP_BLUR_KEY = "biaoka.strip.blur";
		const STRIP_OPACITY_KEY = "biaoka.strip.opacity";
		const STRIP_Y_KEY = "biaoka.strip.y";
		// 胶囊自己的位置：和条子的位置分开存，收起后不会被条子的左边界带跑
		const STRIP_PILL_X_KEY = "biaoka.strip.pillX";
		const STRIP_PILL_Y_KEY = "biaoka.strip.pillY";
		const STRIP_PILL_W = 96;
		const STRIP_PILL_H = 26;

		function entryEnabled(key) {
			return readPref(key, "true") !== "false";
		}

		// 设置里关掉入口后，已挂载的组件要重新渲染才能隐藏
		function useSettingsTick() {
			const [tick, force] = useState(0);
			useEffect(() => {
				const onSettings = () => force(value => value + 1);
				window.addEventListener("biaoka:settings", onSettings);
				return () => window.removeEventListener("biaoka:settings", onSettings);
			}, []);
			return tick;
		}

		function readPref(key, fallback) {
			try {
				const value = localStorage.getItem(key);
				return value === null ? fallback : value;
			} catch {
				return fallback;
			}
		}

		function writePref(key, value) {
			try {
				localStorage.setItem(key, String(value));
			} catch {
				/* storage may be unavailable */
			}
		}

		// 卡片标题取自回复原文，会把 Markdown 记号一起带进来；
		// 列表/悬浮条只负责展示，统一在这里去掉 ** # ` > 这类记号。
		function plainTitle(value, limit = 64) {
			const text = String(value ?? "")
				.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
				.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
				.replace(/^\s{0,3}#{1,6}\s+/gm, "")
				.replace(/#{2,6}\s*/g, "")
				.replace(/\*\*([^*]+)\*\*/g, "$1")
				.replace(/__([^_]+)__/g, "$1")
				.replace(/`([^`]+)`/g, "$1")
				.replace(/^\s*>\s?/gm, "")
				// 表格分隔行（|--|--|）不是内容
				.replace(/\|[\s:|-]{2,}\|?/g, " ")
				.replace(/\s+/g, " ")
				.trim();
			return text.length > limit ? `${text.slice(0, limit).trimEnd()}…` : text;
		}

		// 标签合并：一次可以粘“a,b、c”多个标签，去空、去重（忽略大小写与首尾空格）、
		// 单个截到 40 字，整卡最多 20 个——和服务端上限保持一致，超了不静默吞掉。
		const TAG_MAX_LEN = 40;
		const TAG_MAX_COUNT = 20;
		function mergeTags(list, raw) {
			const out = Array.isArray(list) ? list.slice() : [];
			const seen = new Set(out.map(tag => String(tag).toLowerCase()));
			const incoming = String(raw ?? "").split(/[,，、;；\n]+/).map(tag => tag.trim()).filter(Boolean);
			for (const piece of incoming) {
				const tag = piece.length > TAG_MAX_LEN ? piece.slice(0, TAG_MAX_LEN) : piece;
				const key = tag.toLowerCase();
				if (seen.has(key)) continue;
				if (out.length >= TAG_MAX_COUNT) break;
				seen.add(key);
				out.push(tag);
			}
			return out;
		}

		// 原文快照直接贴进 <pre> 会满屏 **、|、##，读起来像源码。
		// 这里只去记号、不改一个字：表格压成「· a · b」、标题去 #、加粗去 **、代码去反引号。
		// 存储里仍是原样，复制引用拿到的也是原样。
		function readableSnapshot(value) {
			const lines = String(value ?? "").replace(/\r\n/g, "\n").split("\n");
			const out = [];
			let inFence = false;
			const inline = text => text
				.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
				.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1（$2）")
				.replace(/^\s{0,3}#{1,6}\s+/, "")
				.replace(/\*\*([^*]+)\*\*/g, "$1")
				.replace(/__([^_]+)__/g, "$1")
				.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1$2")
				.replace(/`([^`\n]+)`/g, "$1")
				.replace(/^\s*>\s?/, "");
			for (const raw of lines) {
				let line = raw;
				if (/^\s*```/.test(line)) { inFence = !inFence; continue; }
				if (!inFence) {
					if (/^\s*\|?[\s:|-]{3,}\|?\s*$/.test(line) && line.includes("-")) continue;
					if (/^\s*\|/.test(line)) {
						const cells = line.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map(cell => inline(cell.trim())).filter(Boolean);
						line = cells.length ? `· ${cells.join(" · ")}` : "";
					} else {
						line = inline(line);
					}
				}
				out.push(line);
			}
			return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
		}

		// 输入框里显示的引用记号：标题在前、id 在后，至少能看懂是哪张卡
		function tokenFor(card) {
			const title = plainTitle(card?.title, 24).replace(/[\[\]|｜\n]/g, "").trim();
			return title && card?.anchorId ? `[[${title}｜${card.anchorId}]]` : `[[${card?.anchorId ?? ""}]]`;
		}

		// 没建卡也能引用原消息：token 指向 messageId，不落库
		function messageToken(title, messageId) {
			const clean = plainTitle(title, 24).replace(/[\[\]|｜\n]/g, "").trim();
			return clean
				? `[[引用：${clean}｜m_${messageId}]]`
				: `[[引用｜m_${messageId}]]`;
		}

		// 服务端报错是英文实现细节，展示前翻成人话
		function friendlyError(value) {
			const text = String(value?.message ?? value ?? "");
			if (/card not found/i.test(text)) return "这张卡已经不存在了";
			if (/already marked/i.test(text)) return "这条回复已经标过卡了";
			if (/message not found/i.test(text)) return "原消息已不在当前会话";
			if (/request body too large/i.test(text)) return "内容太大，保存失败";
			if (/invalid JSON/i.test(text)) return "数据格式异常，请重试";
			if (/failed to fetch|networkerror|err_/i.test(text)) return "连接中断，请检查后重试";
			if (/timeout|aborted/i.test(text)) return "请求超时，宿主可能正忙，请稍后重试";
			return text || "操作失败，请重试";
		}

		// 浮层/设置：焦点锁在对话框里，Esc 关闭，关掉后把焦点还回去
		function useFocusTrap(ref, onClose) {
			const closeRef = useRef(onClose);
			closeRef.current = onClose;
			useEffect(() => {
				const node = ref.current;
				if (!node) return undefined;
				const previous = document.activeElement;
				const selector = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';
				const focusables = () => [...node.querySelectorAll(selector)].filter(element => element.offsetParent !== null);
				// 焦点落在对话框本身，避免一打开就给出一个「已选中」的按钮
				node.focus({ preventScroll: true });
				const onKey = event => {
					if (event.key === "Escape") {
						event.preventDefault();
						event.stopPropagation();
						closeRef.current?.();
						return;
					}
					if (event.key !== "Tab") return;
					const items = focusables();
					if (items.length === 0) { event.preventDefault(); return; }
					const head = items[0];
					const tail = items[items.length - 1];
					if (event.shiftKey && (document.activeElement === head || !node.contains(document.activeElement))) {
						event.preventDefault();
						tail.focus();
					} else if (!event.shiftKey && (document.activeElement === tail || !node.contains(document.activeElement))) {
						event.preventDefault();
						head.focus();
					}
				};
				document.addEventListener("keydown", onKey, true);
				return () => {
					document.removeEventListener("keydown", onKey, true);
					try { previous?.focus?.({ preventScroll: true }); } catch { /* element may be gone */ }
				};
			}, []);
		}

		// 弹层打开时锁住页面滚动，关掉还原
		function useScrollLock() {
			useEffect(() => {
				const previous = document.body.style.overflow;
				document.body.style.overflow = "hidden";
				return () => { document.body.style.overflow = previous; };
			}, []);
		}

		/* ------------------------------------------------------------ styles */

		function injectCss() {
			const css = `:root{
  --bk-bg:#151517;
  --bk-text:#f2f3f5;
  --bk-2:#a7a8ae;
  --bk-3:#8e9096;
  --bk-line:rgba(255,255,255,.10);
  --bk-line-2:rgba(255,255,255,.06);
  --bk-hover:rgba(255,255,255,.05);
  --bk-surf:rgba(255,255,255,.04);
  --bk-accent:#7aa2f7;
  --bk-accent-bg:rgba(122,162,247,.16);
  --bk-accent-line:rgba(122,162,247,.45);
  --bk-danger:#ff9a9a;
}
.bk-panel{display:flex;flex-direction:column;height:100%;min-height:0;font-size:12.5px;color:var(--bk-text);container-type:inline-size}
.bk-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}

/* 头部：面板模式不再重复页签上的「标卡」，只留会话/范围一行 + 动作 */
.bk-head{display:flex;align-items:flex-start;gap:10px;padding:12px 14px 10px;border-bottom:1px solid var(--bk-line-2);flex:none}
.bk-headmain{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.bk-headtitle{display:flex;align-items:center;gap:8px;min-width:0}
.bk-headtitle b{font-size:14px;font-weight:600;line-height:1.3;letter-spacing:.01em}
.bk-headsub{font-size:11.5px;line-height:1.45;color:var(--bk-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-headacts{display:flex;align-items:center;gap:2px;flex:none;margin-top:-4px;margin-left:auto}
.bk-count{color:var(--bk-3);font-size:11.5px;margin-left:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-left:8px}
.bk-countbadge{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--bk-accent-bg);color:#c6d5ff;font-size:10.5px;font-weight:600;font-variant-numeric:tabular-nums}
.bk-icon{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;background:none;border:none;color:var(--bk-2);cursor:pointer;padding:0;border-radius:7px}
.bk-icon:hover{background:var(--bk-hover);color:var(--bk-text)}
.bk-icon:disabled{opacity:.4;cursor:default}

/* 列表 */
.bk-list{flex:1;min-height:0;overflow:auto;padding:6px 8px 10px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.18) transparent}
.bk-list::-webkit-scrollbar{width:8px;height:8px}
.bk-list::-webkit-scrollbar-thumb{background:rgba(255,255,255,.14);border-radius:4px;border:2px solid transparent;background-clip:padding-box}
.bk-list::-webkit-scrollbar-thumb:hover{background:rgba(255,255,255,.24);background-clip:padding-box}
.bk-settings,.bk-tagbox,.bk-src pre{scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.16) transparent}
.bk-settings::-webkit-scrollbar,.bk-tagbox::-webkit-scrollbar,.bk-src pre::-webkit-scrollbar{width:8px;height:8px}
.bk-settings::-webkit-scrollbar-thumb,.bk-tagbox::-webkit-scrollbar-thumb,.bk-src pre::-webkit-scrollbar-thumb{background:rgba(255,255,255,.14);border-radius:4px;border:2px solid transparent;background-clip:padding-box}
.bk-row{display:flex;align-items:flex-start;gap:4px;padding:11px 8px 11px 12px;border-radius:8px;position:relative;transition:background .12s ease}
.bk-row:hover{background:var(--bk-hover)}
.bk-row:focus-within{background:var(--bk-hover)}
.bk-row.sel{background:rgba(122,162,247,.10)}
.bk-grip{flex:none;align-self:stretch;width:10px;margin-left:-4px;border-radius:4px;cursor:grab;opacity:0;background-image:radial-gradient(circle,rgba(255,255,255,.38) 1px,transparent 1.25px);background-size:4px 4px;background-position:center;transition:opacity .12s ease}
.bk-row:hover .bk-grip,.bk-row:focus-within .bk-grip{opacity:.75}
.bk-grip:active{cursor:grabbing}
.bk-row.drop-before::before,.bk-row.drop-after::after{content:"";position:absolute;left:10px;right:10px;height:2px;border-radius:1px;background:var(--bk-accent);z-index:2}
.bk-row.drop-before::before{top:-1px}
.bk-row.drop-after::after{bottom:-1px}
.bk-rowopen{flex:1;min-width:0;width:100%;display:flex;align-items:flex-start;gap:10px;padding:0;background:none;border:none;color:inherit;text-align:left;font:inherit;cursor:pointer;border-radius:6px}
.bk-dot{width:6px;height:6px;border-radius:50%;border:1.5px solid #8b8d94;flex:none;margin-top:7px;box-sizing:border-box}
.bk-dot.done{background:#3ecf8e;border-color:#3ecf8e}
.bk-dot.arch{background:#777;border-color:#777}
.bk-rowmain{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.bk-rowtitle{flex:1;min-width:0;font-size:13px;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word;color:var(--bk-text)}
.bk-row.done .bk-rowtitle{color:#c9cad0}
.bk-row.arch .bk-rowtitle{color:#b9bac1}
.bk-row.arch .bk-rowmeta{color:var(--bk-3)}
.bk-rowmeta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11px;line-height:1.5;color:var(--bk-2);min-width:0;padding-left:16px;cursor:pointer}
.bk-rowmeta .bk-sep{color:var(--bk-3);opacity:.7}
.bk-statustext{background:none;border:none;padding:0;font:inherit;font-size:11px;line-height:16px;color:var(--bk-3);cursor:pointer;border-radius:4px;flex:none}
.bk-statustext:hover{text-decoration:underline}
.bk-statustext.done{color:#7fd8a8}
.bk-statustext.arch{color:#b9bcc2}
.bk-rownote{font-size:11.5px;line-height:1.45;color:var(--bk-2);padding-left:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-use{font-size:10.5px;line-height:16px;color:#9be8c4;background:rgba(62,207,142,.1);border-radius:4px;padding:0 5px;flex:none;font-variant-numeric:tabular-nums}
.bk-sess{max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#d0d2d8;background:rgba(255,255,255,.06);border-radius:4px;padding:0 5px;font-size:10.5px;line-height:16px}
.bk-tag{font-size:10.5px;line-height:16px;color:#a9c0ff;background:rgba(122,162,247,.12);border-radius:4px;padding:0 5px;flex:none;max-width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-rowact{display:flex;align-items:center;gap:4px;flex:none;padding:0;margin-top:-5px;opacity:0;pointer-events:none;transition:opacity .12s ease}
.bk-row:hover .bk-rowact,.bk-row:focus-within .bk-rowact{opacity:1;pointer-events:auto}
@media (hover:none){.bk-rowact{opacity:.75;pointer-events:auto}}
.bk-act{width:auto;height:24px;display:inline-flex;align-items:center;justify-content:center;background:none;border:none;color:var(--bk-3);opacity:1;cursor:pointer;border-radius:5px;font-size:11px;padding:0 6px;font-family:inherit;flex:none;white-space:nowrap}
.bk-act:hover{color:var(--bk-text);background:rgba(255,255,255,.08)}
.bk-act:disabled{opacity:.35;cursor:default}
.bk-act.danger:hover{color:#ffb4b4;background:rgba(220,90,90,.14)}
.bk-act.warn{width:auto;min-width:52px;padding:0 8px;color:#ffb4b4;background:rgba(220,90,90,.16);font-size:11px;opacity:1}
.bk-rowkid{margin-left:18px;border-left:1px solid var(--bk-line-2);padding-left:2px}
.bk-sesshead{display:flex;align-items:center;gap:6px;padding:12px 8px 4px;font-size:11px;color:var(--bk-3);position:sticky;top:0;background:var(--bk-bg);z-index:1}
.bk-sesshead .bk-n{margin-left:auto;opacity:.8;font-variant-numeric:tabular-nums}

/* 搜索 / 范围 / 状态 */
.bk-bar{display:flex;align-items:center;gap:8px;padding:12px 14px 8px;flex:none}
.bk-search{display:flex;align-items:center;gap:7px;flex:1;min-width:0;height:32px;background:var(--bk-surf);border:1px solid var(--bk-line);border-radius:8px;padding:0 8px 0 10px;color:var(--bk-3);transition:border-color .12s ease,box-shadow .12s ease}
.bk-search:focus-within{border-color:rgba(122,162,247,.65);box-shadow:0 0 0 3px rgba(122,162,247,.12)}
.bk-search .bk-ico{display:inline-flex;align-items:center;font-size:0;flex:none;color:var(--bk-3)}
.bk-search input{flex:1;min-width:0;background:none;border:none;outline:none;color:var(--bk-text);font:inherit;font-size:12.5px;padding:0}
.bk-search input::placeholder{color:var(--bk-3)}
.bk-search .bk-clear{width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;background:none;border:none;color:var(--bk-3);border-radius:5px;cursor:pointer;padding:0;flex:none}
.bk-search .bk-clear:hover{color:var(--bk-text);background:rgba(255,255,255,.08)}
.bk-scope{display:flex;flex:none;background:var(--bk-surf);border:1px solid var(--bk-line);border-radius:8px;padding:2px;gap:2px;height:32px;box-sizing:border-box}
.bk-scope button{background:none;border:none;color:var(--bk-2);font-size:11.5px;padding:0 9px;border-radius:6px;cursor:pointer;white-space:nowrap;font-family:inherit;height:26px}
.bk-scope button:hover{color:var(--bk-text);background:rgba(255,255,255,.05)}
.bk-scope button.on{background:var(--bk-accent-bg);opacity:1;color:#cfdcff;box-shadow:inset 0 0 0 1px rgba(122,162,247,.28)}
.bk-filters{display:flex;align-items:center;flex-wrap:wrap;gap:6px;row-gap:4px;padding:0 14px 10px;flex:none;border-bottom:1px solid var(--bk-line-2);overflow-x:auto;scrollbar-width:none}
.bk-filters::-webkit-scrollbar{display:none}
.bk-chipf{flex:none;height:26px;background:none;border:1px solid var(--bk-line);color:var(--bk-2);border-radius:999px;padding:0 10px;font-size:11.5px;cursor:pointer;white-space:nowrap;font-family:inherit}
.bk-chipf:hover{background:var(--bk-hover);color:var(--bk-text)}
.bk-chipf.on{background:var(--bk-accent-bg);border-color:var(--bk-accent-line);color:#cfdcff}
.bk-chipf .bk-n{margin-left:6px;color:var(--bk-3);font-variant-numeric:tabular-nums}
.bk-chipf.on .bk-n{color:#a9c0ff}

/* 头部入口 */
.bk-hdrbtn{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 6px;background:none;border:none;color:inherit;border-radius:7px;cursor:pointer;opacity:.9;font-family:inherit}
.bk-hdrbtn:hover{background:rgba(127,127,127,.14);opacity:1}
.bk-hdrbtn .bk-hdrn{font-size:11px;opacity:.85;min-width:8px;text-align:left;font-variant-numeric:tabular-nums}
.bk-hdrbtn-icon{padding:0 5px}
.bk-tabtitle{display:inline-flex;align-items:center;gap:4px}
.bk-tabn{font-size:10px;line-height:1;padding:1px 4px;border-radius:8px;background:rgba(122,162,247,.28);color:#c6d5ff}

/* 标卡是插件自带的固定入口，不提供「取消固定」 */
button[aria-label="从侧边栏取消固定标卡"],
button[aria-label="从侧边栏取消固定标卡"] *{display:none !important}
body.bk-page-on [data-sidebar-right-panel][data-sidebar-right-open]{display:none !important}
.bk-pagewrap{height:100%;min-height:0;width:100%;max-width:1200px;margin:0 auto}
.bk-viewwrap{height:100%;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.bk-viewwrap .bk-panel{flex:1;min-height:0}
body.bk-biaoka-view-on [class*="_composerStack"]{display:none!important}
body.bk-biaoka-view-on .bk-minipill,body.bk-biaoka-view-on .bk-strip{display:none!important}
/* 标卡整页是插件自己的页面，不应该被右栏盖住 */

/* 对话区右上角的悬浮条 */
.bk-strip{position:fixed;z-index:820;display:flex;flex-direction:column;align-items:stretch;gap:6px;padding:7px 10px 9px;background:rgba(28,30,36,.96);border:1px solid rgba(255,255,255,.10);border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.42);backdrop-filter:blur(10px);box-sizing:border-box}
.bk-strip-top{display:flex;align-items:center;gap:6px;flex:none;min-width:0;cursor:grab;user-select:none}
.bk-strip-top:active{cursor:grabbing}
.bk-strip-grip{width:8px;height:14px;flex:none;background-image:radial-gradient(circle,rgba(255,255,255,.4) 1px,transparent 1.2px);background-size:4px 4px;background-position:center;opacity:.7}
.bk-strip-acts{margin-left:auto;display:flex;align-items:center;gap:2px;flex:none}
.bk-strip-acts .bk-icon{width:26px;height:26px}
.bk-strip-cards{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding:1px;min-width:0;width:100%}
.bk-strip-cards::-webkit-scrollbar{display:none}
.bk-strip-card{flex:none;width:140px;display:flex;flex-direction:column;text-align:left;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:8px;padding:7px 9px;color:inherit;cursor:pointer;font:inherit}
.bk-strip-card:hover{background:rgba(255,255,255,.09);border-color:rgba(122,162,247,.45)}
.bk-strip-title{font-size:12px;line-height:1.4;min-height:2.8em;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;color:#e9eaee;word-break:break-word}
.bk-strip-meta{display:block;margin-top:auto;padding-top:2px;font-size:11px;color:var(--bk-2);font-variant-numeric:tabular-nums}
.bk-strip-label{flex:none;font-size:10.5px;color:var(--bk-3);letter-spacing:.06em;padding:0 2px 0 4px}
.bk-minipill{position:fixed;z-index:820;display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;background:rgba(28,30,36,.94);border:1px solid rgba(255,255,255,.13);border-radius:999px;color:#cfe0ff;font-size:11px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.3);font-family:inherit;font-variant-numeric:tabular-nums}
.bk-minipill:hover{background:rgba(45,48,58,.98);border-color:rgba(122,162,247,.4)}
.bk-minipill .bk-dot{margin-top:0;border-color:#9db8ff;width:6px;height:6px}
.bk-shelf-all{flex:none;height:28px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);color:#c3d4ff;border-radius:7px;padding:0 9px;font-size:11px;cursor:pointer;white-space:nowrap;font-family:inherit}
.bk-shelf-all:hover{background:rgba(255,255,255,.09)}
.bk-strip-edge{position:absolute;top:0;bottom:0;width:10px;cursor:ew-resize;z-index:3;background:transparent;touch-action:none}
.bk-strip-edge.left{left:0;border-radius:12px 0 0 12px}
.bk-strip-edge.right{right:0;border-radius:0 12px 12px 0}
.bk-strip-resize-badge{position:absolute;right:8px;top:-25px;background:#23252c;border:1px solid rgba(255,255,255,.14);border-radius:6px;padding:1px 7px;font-size:10.5px;line-height:18px;color:var(--bk-2);box-shadow:0 4px 12px rgba(0,0,0,.35);pointer-events:none}
.bk-shelf-close{flex:none;width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;background:none;border:none;color:var(--bk-3);cursor:pointer;padding:0;border-radius:6px}
.bk-shelf-close:hover{background:rgba(255,255,255,.08);color:#fff}

/* 已标回复左侧竖条：视觉 2px，热区 12px */
.bk-rail{position:absolute;left:-20px;top:0;bottom:0;width:24px;padding:0;border:none;background:transparent;cursor:pointer;border-radius:6px}
.bk-rail::before{content:"";position:absolute;left:50%;top:0;bottom:0;width:2px;border-radius:2px;background:rgba(122,162,247,.75);transform:translateX(-50%);transition:background .12s ease,width .12s ease}
.bk-rail:hover::before{background:#8fb4ff;width:3px}

/* 轮次尾部引用 */
.bk-refs{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:8px 0 2px;font-size:11px;color:var(--bk-3)}
.bk-ref{display:inline-flex;align-items:center;gap:5px;max-width:280px;height:24px;padding:0 8px;border:1px solid rgba(122,162,247,.35);border-radius:9px;background:rgba(122,162,247,.10);color:#c3d4ff;font-size:11px;cursor:pointer;font-family:inherit}
.bk-ref:hover{background:rgba(122,162,247,.18)}
.bk-ref .t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* 整页 */
.bk-page{width:100%;height:100%;min-height:0}
.bk-page .bk-list{padding:8px 18px;max-width:956px;margin:0 auto;width:100%;box-sizing:border-box}
.bk-page .bk-head{padding:20px 18px 14px;max-width:956px;margin:0 auto;width:100%;box-sizing:border-box}
.bk-page .bk-headtitle b{font-size:20px;letter-spacing:0}
.bk-page .bk-headsub{font-size:12px}
.bk-page .bk-bar,.bk-page .bk-filters{max-width:956px;margin:0 auto;width:100%;box-sizing:border-box}
.bk-page .bk-bar{padding-left:18px;padding-right:18px}
.bk-page .bk-filters{padding-left:18px;padding-right:18px}
.bk-page .bk-rowopen{padding:0}
.bk-page .bk-rowtitle{font-size:14px}
.bk-page .bk-row{padding:14px 8px 14px 12px}
.bk-page .bk-rowmeta{font-size:11.5px}
.bk-page .bk-foot{padding:9px 18px;max-width:956px;margin:0 auto;width:100%;box-sizing:border-box}
.bk-page .bk-empty{padding:64px 24px}
/* 视图/面板不重复标题，顶部只留一条紧凑动作带 */
.bk-viewwrap .bk-head{padding-top:6px;padding-bottom:6px;min-height:40px;align-items:center}
.bk-panel:not(.bk-page) .bk-head{padding:6px 10px 4px;min-height:36px}
button.bk-sess{border:none;cursor:pointer;font-family:inherit}
button.bk-sess:hover{background:rgba(122,162,247,.18)}

/* 空 / 加载 / 错误 */
.bk-empty{display:flex;flex-direction:column;align-items:center;gap:5px;padding:22px 16px;text-align:center;color:var(--bk-2)}
.bk-empty-ico{width:38px;height:38px;border-radius:11px;background:var(--bk-accent-bg);display:flex;align-items:center;justify-content:center;color:#a9c0ff;margin-bottom:2px}
.bk-empty b{font-size:13px;font-weight:600;color:var(--bk-text)}
.bk-empty span{font-size:11.5px;line-height:1.6;max-width:260px}
.bk-empty .bk-btn{margin-top:6px}
.bk-skel{padding:8px 4px}
.bk-skelrow{display:flex;gap:10px;padding:12px;border-radius:8px}
.bk-skeldot{width:6px;height:6px;border-radius:50%;background:rgba(255,255,255,.12);margin-top:6px;flex:none}
.bk-skelmain{flex:1;display:flex;flex-direction:column;gap:8px}
.bk-skelbar{height:10px;border-radius:5px;background:linear-gradient(90deg,rgba(255,255,255,.06) 0%,rgba(255,255,255,.13) 50%,rgba(255,255,255,.06) 100%);background-size:200% 100%;animation:bk-shimmer 1.2s linear infinite}
.bk-skelbar.w2{width:62%}
.bk-skelbar.h2{height:8px;opacity:.7}
@keyframes bk-shimmer{from{background-position:200% 0}to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){
  .bk-skelbar{animation:none}
  .bk-toast,.bk-toast.out,.bk-row,.bk-rowact,.bk-rail::before{transition:none}
}

.bk-foot{display:flex;align-items:center;gap:8px;padding:8px 14px;border-top:1px solid var(--bk-line-2);flex:none;color:var(--bk-2);font-size:11.5px}
.bk-foot button{display:inline-flex;align-items:center;gap:6px;height:26px;background:none;border:none;color:var(--bk-2);font-size:11.5px;cursor:pointer;padding:0 8px;border-radius:6px;font-family:inherit}
.bk-foot button:hover{background:var(--bk-hover);color:var(--bk-text)}
.bk-foot .bk-right{margin-left:auto;color:var(--bk-3);font-variant-numeric:tabular-nums}

/* 详情 */
.bk-detail{display:flex;flex-direction:column;gap:13px;padding:4px 14px 0;height:100%;min-height:0;overflow:auto;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.18) transparent;outline:none}
.bk-detail:focus,.bk-detail:focus-visible{outline:none}
.bk-detail::-webkit-scrollbar{width:8px}
.bk-detail::-webkit-scrollbar-thumb{background:rgba(255,255,255,.14);border-radius:4px;border:2px solid transparent;background-clip:padding-box}
.bk-back{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;background:none;border:none;color:var(--bk-2);cursor:pointer;font-size:12px;height:28px;padding:0 8px;margin-left:-8px;border-radius:6px;font-family:inherit}
.bk-back:hover{background:var(--bk-hover);color:var(--bk-text)}
.bk-titleinput{display:block;width:100%;box-sizing:border-box;background:transparent;border:none;border-bottom:1px solid transparent;color:var(--bk-text);font-size:17px;font-weight:600;line-height:1.45;padding:4px 2px 8px;outline:none;resize:none;overflow:hidden;min-height:36px;font-family:inherit}
.bk-titleinput:hover{border-bottom-color:var(--bk-line)}
.bk-titleinput:focus{border-bottom-color:var(--bk-accent)}
.bk-titleinput::placeholder{font-weight:400;color:var(--bk-3)}
.bk-statusrow{display:flex;align-items:center;gap:10px}
.bk-statusrow .bk-seg{flex:1}
.bk-dsection{display:flex;flex-direction:column;gap:12px;padding-top:16px;border-top:1px solid var(--bk-line-2)}
.bk-dsection:first-of-type{border-top:none;padding-top:0}
.bk-dsection-head{font-size:11px;font-weight:600;letter-spacing:.08em;color:var(--bk-3)}
.bk-attr-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px 16px}
.bk-statuspick{position:relative;display:flex;align-items:center}
.bk-statuspick .bk-select{padding-left:28px}
.bk-sdot{position:absolute;left:11px;top:50%;width:6px;height:6px;border-radius:50%;border:1.5px solid #8b8d94;box-sizing:border-box;transform:translateY(-50%);pointer-events:none;z-index:1}
.bk-sdot.done{background:#3ecf8e;border-color:#3ecf8e}
.bk-sdot.arch{background:#777;border-color:#777}
.bk-srcmeta{display:flex;align-items:center;gap:8px;min-height:34px;min-width:0}
.bk-srcmeta .bk-meta{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-session{position:relative;flex:0 1 224px;min-width:0}
.bk-session select{width:100%;height:32px;appearance:none;background:var(--bk-surf);border:1px solid var(--bk-line);border-radius:8px;color:var(--bk-text);font:inherit;font-size:12px;padding:0 26px 0 10px;outline:none;cursor:pointer}
.bk-session::after{content:"";position:absolute;right:10px;top:50%;width:6px;height:6px;border-right:1.5px solid var(--bk-2);border-bottom:1.5px solid var(--bk-2);transform:translateY(-70%) rotate(45deg);pointer-events:none}
.bk-session select:focus{border-color:rgba(122,162,247,.7);box-shadow:0 0 0 3px rgba(122,162,247,.12)}
.bk-sessionwrap{flex:0 1 224px;min-width:0;order:-1}
.bk-more{display:flex;justify-content:center;padding:10px 0 4px}
.bk-sessionpick{width:100%}
@container (max-width:520px){.bk-bar{flex-wrap:wrap}.bk-search{flex-basis:100%}.bk-sessionwrap{flex:1 1 100%}}
.bk-seg-sm button{font-size:11.5px}
.bk-two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@container (max-width:420px){.bk-two{grid-template-columns:1fr}}
/* 窄面板里行内只留「引用」「完成」，回到原对话/删除在详情里做，给标题让出宽度 */
@container (max-width:460px){
  .bk-rowact .bk-act[data-act="locate"],
  .bk-rowact .bk-act[data-act="delete"]{display:none}
}
@media (max-width:520px){.bk-two{grid-template-columns:1fr}}
.bk-section{display:flex;flex-direction:column;gap:9px;padding-top:14px;border-top:1px solid var(--bk-line-2)}
.bk-sectionhead{font-size:12px;font-weight:600;color:var(--bk-text)}
.bk-hint{display:block;font-weight:400;font-size:11px;color:var(--bk-3);margin:2px 0 0}
.bk-field{display:flex;flex-direction:column;gap:6px}
.bk-label{font-size:11.5px;color:var(--bk-2);font-weight:500}
.bk-input,.bk-note,.bk-select{width:100%;box-sizing:border-box;background:var(--bk-surf);border:1px solid var(--bk-line);color:var(--bk-text);border-radius:8px;padding:8px 10px;font:inherit;font-size:12.5px;outline:none}
.bk-input,.bk-select{height:34px;padding-top:0;padding-bottom:0}
.bk-input:focus,.bk-note:focus,.bk-select:focus{border-color:rgba(122,162,247,.7);box-shadow:0 0 0 3px rgba(122,162,247,.12)}
.bk-note{min-height:96px;resize:vertical;line-height:1.6}
.bk-select{appearance:none;padding-right:28px;background-image:linear-gradient(45deg,transparent 50%,var(--bk-2) 50%),linear-gradient(135deg,var(--bk-2) 50%,transparent 50%);background-position:calc(100% - 15px) 14px,calc(100% - 10px) 14px;background-size:5px 5px,5px 5px;background-repeat:no-repeat}
.bk-footer{display:flex;align-items:center;gap:8px;min-height:60px;padding:12px 0;border-top:1px solid var(--bk-line-2);position:sticky;bottom:0;background:var(--bk-bg);margin-top:auto}
.bk-modal .bk-footer{background:#1c1d22}
.bk-spacer{flex:1}
.bk-link{display:inline-flex;align-items:center;gap:5px;background:none;border:none;color:var(--bk-2);cursor:pointer;font-size:12px;height:28px;padding:0 8px;border-radius:6px;font-family:inherit}
.bk-link:hover{color:var(--bk-text);background:var(--bk-hover)}
.bk-link.danger{color:var(--bk-danger)}
.bk-link.danger:hover{background:rgba(220,90,90,.12)}
.bk-confirm{display:flex;flex-direction:column;gap:9px;padding:12px;border:1px solid rgba(220,90,90,.3);border-radius:10px;background:rgba(160,50,50,.09)}
.bk-confirm-title{font-size:13px;font-weight:600}
.bk-confirm-body{display:flex;flex-direction:column;gap:7px;font-size:11.5px;line-height:1.6;color:var(--bk-2)}
.bk-confirm-body label{display:flex;align-items:center;gap:8px;cursor:pointer}
.bk-confirm-body input[type=radio]{accent-color:#5b83e8;margin:0}
.bk-seg{display:flex;align-items:center;min-height:34px;background:var(--bk-surf);border:1px solid var(--bk-line);border-radius:8px;padding:2px;gap:2px}
.bk-seg-sm{min-height:32px}
.bk-seg button{flex:1;background:none;border:none;color:var(--bk-2);padding:0 6px;height:28px;border-radius:6px;cursor:pointer;font-size:12px;font-family:inherit;white-space:nowrap}
.bk-seg button:hover{color:var(--bk-text);background:rgba(255,255,255,.05)}
.bk-seg button.on{background:var(--bk-accent-bg);opacity:1;color:#d7e2ff;box-shadow:inset 0 0 0 1px rgba(122,162,247,.28)}
.bk-seg button.on.done{color:#9be8c4}
.bk-seg button.on.arch{color:#c9cad1}
.bk-tagbox{display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-height:34px;max-height:80px;overflow:auto;padding:5px 7px;background:var(--bk-surf);border:1px solid var(--bk-line);border-radius:8px}
.bk-tagbox:focus-within{border-color:rgba(122,162,247,.7);box-shadow:0 0 0 3px rgba(122,162,247,.12)}
.bk-tagchip{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 6px;background:rgba(122,162,247,.14);color:#b9c9ee;border-radius:5px;font-size:11.5px;white-space:nowrap}
.bk-tagchip button{position:relative;width:16px;height:16px;display:inline-flex;align-items:center;justify-content:center;background:none;border:none;color:inherit;cursor:pointer;padding:0;font-size:12px;line-height:1;opacity:.7;border-radius:4px}
.bk-tagchip button::after{content:"";position:absolute;inset:-4px;border-radius:5px}
.bk-tagchip button:hover{opacity:1;background:rgba(255,255,255,.12)}
.bk-taginput{flex:1;min-width:80px;height:22px;background:none;border:none;color:var(--bk-text);outline:none;font:inherit;font-size:12px;padding:0}
.bk-meta{color:var(--bk-3);font-size:11.5px;line-height:1.7;flex:1;font-variant-numeric:tabular-nums}
.bk-meta-row{display:flex;align-items:flex-start;gap:10px;min-width:0}
.bk-srcgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px 16px}
.bk-srcitem{display:flex;flex-direction:column;gap:2px;min-width:0}
.bk-srcitem .bk-sk{font-size:11px;color:var(--bk-3)}
.bk-srcitem .bk-sv{font-size:12px;color:var(--bk-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-srcactions{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-top:2px}
.bk-usages{display:flex;flex-direction:column;gap:4px}
.bk-usage{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;padding:6px 8px;background:var(--bk-surf);border:1px solid var(--bk-line-2);border-radius:6px;color:var(--bk-2);font:inherit;font-size:12px;text-align:left;cursor:pointer}
.bk-usage:hover{background:var(--bk-hover);color:var(--bk-text)}
.bk-usage .bk-uname{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-usage .bk-ucount{flex:none;color:var(--bk-3);font-size:11px;font-variant-numeric:tabular-nums}
.bk-emptyline{font-size:11.5px;line-height:1.65;color:var(--bk-3)}
.bk-src summary{cursor:pointer;color:var(--bk-2);font-size:11.5px}
.bk-src summary:hover{color:var(--bk-text)}
.bk-src pre{margin:8px 0 0;padding:10px 12px;background:var(--bk-surf);border:1px solid var(--bk-line-2);border-radius:8px;white-space:pre-wrap;word-break:break-word;font:inherit;font-size:11.5px;line-height:1.65;max-height:220px;overflow:auto;color:var(--bk-2)}
.bk-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:auto;padding-top:10px}
.bk-btn{height:32px;background:rgba(255,255,255,.06);border:1px solid var(--bk-line);color:var(--bk-text);border-radius:8px;padding:0 12px;font-size:12.5px;cursor:pointer;font-family:inherit}
.bk-btn:hover{background:rgba(255,255,255,.10)}
.bk-btn.primary{background:#3f68d8;border-color:#3f68d8;color:#fff}
.bk-btn.primary:hover{background:#446fdf}
.bk-btn.danger{color:var(--bk-danger);border-color:rgba(220,90,90,.35);background:rgba(160,50,50,.10)}
.bk-btn:disabled{opacity:.45;cursor:default}
.bk-warn{color:#f0b429;font-size:11.5px;line-height:1.6}
.bk-act:disabled,.bk-seg button:disabled,.bk-scope button:disabled,.bk-chipf:disabled{opacity:.35;cursor:not-allowed}
.bk-back{position:sticky;top:0;z-index:2;align-self:stretch;width:100%;box-sizing:border-box;margin-left:0;background:var(--bk-bg);padding-top:4px;padding-bottom:4px}
.bk-modal .bk-back{background:#1c1d22}
.bk-footer{box-shadow:0 -10px 14px -12px rgba(0,0,0,.65)}

/* 删除确认 */
.bk-modal.bk-modal-sm{width:min(420px,calc(100vw - 48px))}
.bk-modal.bk-modal-detail{width:min(640px,calc(100vw - 48px))}
.bk-mark-body{display:flex;flex-direction:column;gap:12px;font-size:12.5px;line-height:1.7;color:var(--bk-2)}
.bk-mark-body p{margin:0}
.bk-del-body{font-size:12.5px;line-height:1.7;color:var(--bk-2)}
.bk-del-body p{margin:6px 0 0}
.bk-del-name{font-size:14px;line-height:1.5;color:var(--bk-text);font-weight:600;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
.bk-modal-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:18px;padding-top:14px;border-top:1px solid var(--bk-line-2)}
.bk-btn.danger-solid{background:#c24545;border-color:#c24545;color:#fff}
.bk-btn.danger-solid:hover{background:#b53c3c}

/* 消息里的引用胶囊 */
.bk-chip{display:inline-flex;align-items:center;gap:5px;padding:0 7px;border:1px solid rgba(122,162,247,.45);border-radius:9px;background:rgba(122,162,247,.13);cursor:pointer;line-height:1.6;vertical-align:baseline;font-size:.95em;max-width:220px;font-family:inherit;color:inherit}
.bk-chip:hover{background:rgba(122,162,247,.22)}
.bk-chip.arch{border-style:dashed;opacity:.7}
.bk-chip.gone{border-style:dotted;opacity:.45;cursor:default;text-decoration:line-through}
.bk-chip.deleted{border-style:dashed;opacity:.62;cursor:default}
.bk-chip .bk-chip-ico{opacity:.8;font-size:.9em}
.bk-chip .bk-chip-t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-chip.quote{border-color:rgba(148,163,184,.45);background:rgba(148,163,184,.12)}
.bk-chip.quote:hover{background:rgba(148,163,184,.2)}

/* 回复动作行 */
.bk-iconbtn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:none;background:none;color:inherit;opacity:1;cursor:pointer;border-radius:6px}
.bk-iconbtn:hover{background:rgba(127,127,127,.14)}
.bk-iconbtn.marked{color:#9db8ff}
.bk-iconbtn:disabled{opacity:.35;cursor:default}
.bk-mark{background:none;border:none;color:inherit;opacity:.55;cursor:pointer;font-size:11px;padding:2px 5px;border-radius:5px;display:inline-flex;align-items:center;gap:4px}
.bk-mark:hover{opacity:1;background:rgba(127,127,127,.14)}
.bk-menu{display:inline-flex;gap:4px;margin-left:6px;vertical-align:middle}
.bk-menu button{background:rgba(127,127,127,.12);border:1px solid rgba(127,127,127,.28);color:inherit;border-radius:6px;font-size:10.5px;padding:1px 6px;cursor:pointer}
.bk-menu button:hover{background:rgba(127,127,127,.22)}

/* 浮层 / 设置 */
.bk-overlay{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.56);display:flex;align-items:flex-start;justify-content:center;padding:32px 24px;overflow:hidden;overscroll-behavior:contain}
.bk-modal{width:min(560px,calc(100vw - 48px));max-height:min(820px,calc(100vh - 80px));display:flex;flex-direction:column;background:#1c1d22;color:var(--bk-text);border:1px solid rgba(255,255,255,.10);border-radius:14px;box-shadow:0 24px 70px rgba(0,0,0,.6);padding:0 18px 18px;font-size:12.5px;position:relative}
.bk-modal:focus,.bk-modal:focus-visible{outline:none}
.bk-modal .bk-detail{padding:0;height:auto;max-height:min(720px,calc(100vh - 190px));overflow:auto}
.bk-mhead{display:flex;align-items:center;height:56px;padding:0 0 0 2px;border-bottom:1px solid var(--bk-line-2);margin-bottom:14px;flex:none;gap:8px}
.bk-mhead b{font-size:14px;font-weight:600}
.bk-mhead .bk-mheadsub{font-size:11.5px;color:var(--bk-3);margin-left:2px}
.bk-close{margin-left:auto;width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;background:none;border:none;color:var(--bk-2);opacity:1;cursor:pointer;padding:0;border-radius:8px;font-size:0}
.bk-close:hover{background:var(--bk-hover);color:var(--bk-text)}
.bk-settings{display:flex;flex-direction:column;flex:1;font-size:12.5px;min-height:0;overflow:auto;padding-right:2px}
.bk-modal-settings{padding-right:4px}
.bk-modal-settings .bk-mhead{padding-right:14px}
.bk-modal-settings .bk-settings{padding-right:16px;scrollbar-gutter:stable}
.bk-modal-settings .bk-settings::-webkit-scrollbar{width:6px}
.bk-modal-settings .bk-settings-foot{padding-right:14px}
.bk-set-head{display:flex;flex-direction:column;gap:3px;margin-bottom:8px}
.bk-set-head b{font-size:14px;font-weight:600}
.bk-set-head span{font-size:11.5px;color:var(--bk-3)}
.bk-set-row{display:flex;align-items:flex-start;gap:12px;min-height:44px;padding:10px 0;cursor:pointer;border-bottom:1px solid rgba(255,255,255,.045)}
.bk-settings>*{flex:none}
.bk-set-row{flex:none}
.bk-set-row:last-of-type{border-bottom:none}
.bk-set-row>span:first-child{flex:1;min-width:0;font-size:12.5px;line-height:1.45;display:flex;flex-direction:column;gap:2px}
.bk-set-row .bk-hint{margin:0}
.bk-set-row input[type=checkbox]{width:16px;height:16px;margin:2px 0 0;accent-color:#5b83e8;flex:none;cursor:pointer}
.bk-set-row:hover>span:first-child{color:#fff}
.bk-set-row input[type=range]{width:150px;flex:none;align-self:center;accent-color:#5b83e8}
.bk-set-val{font-size:11px;color:var(--bk-3);min-width:42px;text-align:right;flex:none;align-self:center}
.bk-set-row .bk-seg{flex:none;align-self:center;min-height:32px;padding:2px}
.bk-set-row .bk-seg button{height:26px;min-width:38px;font-size:12px;padding:0 8px}
.bk-set-row .bk-btn{flex:none;align-self:center}
.bk-fold{margin-top:14px;border-top:1px solid rgba(255,255,255,.06);padding-top:8px}
.bk-fold>summary{display:flex;align-items:center;gap:8px;cursor:pointer;list-style:none;font-size:11px;font-weight:600;color:var(--bk-3);letter-spacing:.04em;padding:4px 0}
.bk-fold>summary::-webkit-details-marker{display:none}
.bk-fold>summary::after{content:"展开";font-weight:400;font-size:10.5px;letter-spacing:0;color:var(--bk-3);opacity:.75}
.bk-fold[open]>summary::after{content:"收起"}
.bk-foldmeta{margin-left:auto;font-weight:400;font-size:10.5px;letter-spacing:0;color:var(--bk-3);opacity:.8}
.bk-set-group-inline{display:flex;align-items:center;gap:8px}
.bk-set-group-inline .bk-foldmeta{margin-left:auto}
.bk-foldbody{padding-top:2px}
.bk-set-stack{flex-wrap:wrap}
.bk-set-inline{display:flex;align-items:center;gap:8px;width:100%;flex:none;min-width:0}
.bk-set-inline .bk-set-select{flex:1;min-width:0}
.bk-picker{position:relative;display:flex;align-items:center;gap:8px;width:100%;height:34px;background:var(--bk-surf);border:1px solid var(--bk-line);border-radius:8px;color:var(--bk-text);font:inherit;font-size:12.5px;padding:0 28px 0 10px;text-align:left;cursor:pointer}
.bk-picker:hover{border-color:var(--bk-line-2)}
.bk-picker:focus-visible{outline:2px solid #8fb4ff;outline-offset:2px}
.bk-picker:disabled{opacity:.5;cursor:default}
.bk-picker-v{flex:1;min-width:0;display:flex;align-items:center;gap:7px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-picker-c{position:absolute;right:11px;top:50%;width:6px;height:6px;border-right:1.5px solid var(--bk-2);border-bottom:1.5px solid var(--bk-2);transform:translateY(-70%) rotate(45deg);pointer-events:none}
.bk-pickermenu{position:fixed;z-index:2147483000;padding:4px;background:rgba(48,49,54,.94);backdrop-filter:blur(40px) saturate(150%);-webkit-backdrop-filter:blur(40px) saturate(150%);border-radius:12px;box-shadow:0 0 0 .5px rgba(255,255,255,.10),0 12px 32px rgba(0,0,0,.45);max-height:268px;overflow:auto;box-sizing:border-box}
.bk-pickerrow{display:flex;align-items:center;gap:8px;width:100%;min-height:34px;padding:6px 8px;border:none;border-radius:8px;background:transparent;color:var(--bk-text);font:inherit;font-size:12.5px;text-align:left;cursor:pointer}
.bk-pickerrow:hover,.bk-pickerrow.active{background:rgba(255,255,255,.08)}
.bk-pickerrow:disabled{opacity:.35;cursor:not-allowed}
.bk-pickerrow.on{color:#cfdcff}
.bk-pickerrow .bk-picker-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-picker-check{flex:none;color:#9cc0ff}
.bk-pdot{flex:none;width:6px;height:6px;border-radius:50%;border:1.5px solid #8b8d94;box-sizing:border-box}
.bk-pdot.done{background:#3ecf8e;border-color:#3ecf8e}
.bk-pdot.arch{background:#777;border-color:#777}
.bk-set-select{width:128px;flex:none;height:32px}
.bk-set-group{margin-top:16px;padding-top:0;border-top:none;font-size:11px;font-weight:600;color:var(--bk-3);letter-spacing:.04em}
.bk-settings-foot{display:flex;justify-content:flex-end;padding-top:14px;margin-top:8px;border-top:1px solid var(--bk-line-2);flex:none}
.bk-input:disabled,.bk-note:disabled{opacity:.5;cursor:not-allowed}

/* 独立窗口（插件自己的，不依赖宿主浮层） */
.bk-floatwin{position:fixed;z-index:8500;display:flex;flex-direction:column;background:#16171b;border:1px solid rgba(255,255,255,.12);border-radius:14px;box-shadow:0 24px 70px rgba(0,0,0,.6);overflow:hidden;box-sizing:border-box;color:var(--bk-text);font-size:12.5px}
.bk-floatwin-bar{display:flex;align-items:center;gap:8px;height:34px;padding:0 8px 0 12px;background:#1c1d22;border-bottom:1px solid var(--bk-line-2);cursor:move;flex:none;user-select:none}
.bk-floatwin-grip{width:8px;height:14px;flex:none;background-image:radial-gradient(circle,rgba(255,255,255,.4) 1px,transparent 1.2px);background-size:4px 4px;background-position:0 0;opacity:.8}
.bk-floatwin-title{font-size:12.5px;font-weight:600;flex:none}
.bk-floatwin-sub{font-size:11.5px;color:var(--bk-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}
.bk-floatwin-acts{margin-left:auto;display:flex;gap:2px;flex:none}
.bk-floatwin-acts .bk-icon{width:26px;height:26px}
.bk-floatwin-body{flex:1;min-height:0;display:flex}
.bk-floatwin-body .bk-panel{flex:1;min-height:0}
.bk-floatwin-resize{position:absolute;right:0;bottom:0;width:16px;height:16px;cursor:nwse-resize;touch-action:none}
.bk-floatwin-resize::before{content:"";position:absolute;right:3px;bottom:3px;width:8px;height:8px;border-right:2px solid rgba(255,255,255,.3);border-bottom:2px solid rgba(255,255,255,.3);border-radius:0 0 3px 0}

/* 轻提示 */
.bk-toast-host{position:fixed;left:50%;bottom:clamp(88px,16vh,180px);transform:translateX(-50%);z-index:10001;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none}
.bk-toast{display:flex;align-items:center;gap:8px;background:#23252c;color:#f2f3f5;border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:9px 14px;font-size:12.5px;box-shadow:0 12px 34px rgba(0,0,0,.45);opacity:1;transition:opacity .22s ease,transform .22s ease}
.bk-toast::before{content:"✓";display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:rgba(62,207,142,.16);color:#7fcf9f;font-size:11px;line-height:1;flex:none}
.bk-toast.err{border-color:rgba(255,120,120,.38);color:#ffd9d9}
.bk-toast.err::before{content:"!";background:rgba(255,120,120,.16);color:#ff9a9a;font-weight:700}
.bk-toast .bk-toast-ico{display:inline-flex;color:#9be8c4}
.bk-toast.err .bk-toast-ico{color:#ff9a9a}
.bk-toast.out{opacity:0;transform:translateY(6px)}

/* 焦点：只在键盘导航时出现 */
.bk-panel button:focus-visible,.bk-panel [tabindex]:focus-visible,
.bk-modal button:focus-visible,.bk-modal input:focus-visible,.bk-modal textarea:focus-visible,.bk-modal select:focus-visible,
.bk-strip button:focus-visible,.bk-minipill:focus-visible,
.bk-chip:focus-visible,.bk-ref:focus-visible,.bk-rail:focus-visible{
  outline:2px solid #8fb4ff;outline-offset:2px
}
.bk-search input:focus-visible{outline:none}
.bk-panel .bk-titleinput:focus-visible{outline:2px solid #8fb4ff;outline-offset:2px;border-radius:6px}
.bk-panel button:focus:not(:focus-visible),.bk-modal button:focus:not(:focus-visible){outline:none}

/* 标卡的引用 chip：把宿主默认的 @ 标记换成书签。
   只命中 source="标卡" 的 chip；宿主结构变了选择器失配，就自然退回 @。 */
@supports ((-webkit-mask-image:linear-gradient(#000,#000)) or (mask-image:linear-gradient(#000,#000))){
  [data-composer-chip="标卡"] > span > span:first-child{
    font-size:0 !important;width:13px;height:13px;align-self:center;
    background:currentColor;
    -webkit-mask:url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2016%2016'%3E%3Cpath%20d='M4%202.75h8a.75.75%200%200%201%20.75.75v10.1a.4.4%200%200%201-.62.34L8%2011.2l-4.13%202.74a.4.4%200%200%201-.62-.34V3.5A.75.75%200%200%201%204%202.75Z'%20fill='none'%20stroke='%23000'%20stroke-width='1.5'%20stroke-linejoin='round'/%3E%3C/svg%3E") center/contain no-repeat;
    mask:url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2016%2016'%3E%3Cpath%20d='M4%202.75h8a.75.75%200%200%201%20.75.75v10.1a.4.4%200%200%201-.62.34L8%2011.2l-4.13%202.74a.4.4%200%200%201-.62-.34V3.5A.75.75%200%200%201%204%202.75Z'%20fill='none'%20stroke='%23000'%20stroke-width='1.5'%20stroke-linejoin='round'/%3E%3C/svg%3E") center/contain no-repeat;
  }
}
[data-composer-chip="标卡"] > span{cursor:pointer}
[data-composer-chip="标卡引用"] > span > span:first-child{display:none}
[data-composer-chip="标卡引用"] > span{cursor:pointer}

/* ============================================================
   2.0 视觉与交互重构（覆盖层，不删除旧规则）
   目标：一套卡片行、一行头部、三档详情、贴边浮层
   ============================================================ */
.bk-panel{position:relative;container-type:inline-size}

/* ---- 头部：一行 46px，标题 + 计数 + 动作 ---- */
.bk-head{align-items:center;padding:9px 12px;min-height:46px;gap:8px}
.bk-headmain{flex-direction:row;align-items:center;gap:8px;min-width:0}
.bk-headtitle{gap:7px}
.bk-headtitle b{font-size:14px;letter-spacing:0}
.bk-headsub{font-size:11px;color:var(--bk-3)}
.bk-headacts{margin-top:0;margin-left:auto;gap:1px}
.bk-count{margin-left:0;padding-left:0;font-size:11px;color:var(--bk-3)}
.bk-countbadge{height:17px;min-width:17px;font-size:10px}
.bk-icon{width:26px;height:26px;border-radius:6px}

/* ---- 列表：卡片行 ---- */
.bk-list{padding:8px 10px 10px}
.bk-row{
  margin:0 0 6px;padding:9px 8px 9px 13px;border-radius:11px;
  background:rgba(255,255,255,.032);
  border:1px solid rgba(255,255,255,.065);
  transition:background .12s ease,border-color .12s ease;
}
.bk-row::before{
  content:"";position:absolute;left:0;top:9px;bottom:9px;width:3px;
  border-radius:0 3px 3px 0;background:#5f7fd6;opacity:.95;
}
.bk-row.done::before{background:#37b57c}
.bk-row.arch::before{background:#565860}
.bk-row:hover{background:rgba(255,255,255,.055);border-color:rgba(255,255,255,.12)}
.bk-row:focus-within{background:rgba(255,255,255,.055);border-color:rgba(255,255,255,.14)}
.bk-row.sel{background:rgba(122,162,247,.10);border-color:rgba(122,162,247,.45)}
.bk-rowopen{gap:0;border-radius:8px}
.bk-rowtitle{font-size:13.5px;line-height:1.48}
.bk-rowmeta{padding-left:0;gap:5px;font-size:10.5px;row-gap:2px}
.bk-rownote{padding-left:0;font-size:11px;color:#8d8f96;margin-top:1px}
.bk-statustext{
  display:inline-flex;align-items:center;height:18px;padding:0 7px;border-radius:999px;
  font-size:10px;font-weight:600;line-height:1;letter-spacing:.02em;
  background:rgba(122,162,247,.14);color:#a9c0ff;
}
.bk-statustext:hover{text-decoration:none;background:rgba(122,162,247,.22)}
.bk-statustext.done{background:rgba(62,207,142,.14);color:#7fd8a8}
.bk-statustext.done:hover{background:rgba(62,207,142,.22)}
.bk-statustext.arch{background:rgba(255,255,255,.06);color:#b9bcc2}
.bk-use{background:rgba(62,207,142,.10);color:#8fd8b0;font-size:10px;line-height:17px;border-radius:4px;padding:0 5px}
.bk-tag{font-size:10px;line-height:17px;max-width:88px}
.bk-sess{font-size:10px;line-height:17px;max-width:132px}
.bk-sep{opacity:.45}
.bk-rowact{margin-top:-3px;gap:1px}
.bk-act{height:22px;font-size:10.5px;padding:0 5px;border-radius:5px}
.bk-grip{opacity:0}
.bk-rowkid{margin-left:15px;border-left-color:rgba(255,255,255,.07)}
.bk-rowkid::before{opacity:.5}

/* page 不再单独拉大行，只放宽容器 */
.bk-page .bk-list{padding:8px 16px 12px;max-width:1200px}
.bk-page .bk-row{padding:10px 10px 10px 14px;margin-bottom:6px}
.bk-page .bk-rowtitle{font-size:13.5px}
.bk-page .bk-rowmeta{font-size:10.5px}
.bk-page .bk-head{padding:14px 16px 12px;max-width:1200px;min-height:auto;align-items:center}
.bk-page .bk-headtitle b{font-size:19px;letter-spacing:0}
.bk-page .bk-bar,.bk-page .bk-filters,.bk-page .bk-foot{max-width:1200px}
.bk-page .bk-bar{padding-left:16px;padding-right:16px}
.bk-page .bk-filters{padding-left:16px;padding-right:16px}

/* ---- 工具条 ---- */
.bk-bar{padding:8px 12px 6px;gap:6px}
.bk-search{height:30px;border-radius:8px}
.bk-scope{height:30px;padding:2px}
.bk-scope button{height:24px;font-size:11px;padding:0 8px}
.bk-filters{padding:0 12px 8px;gap:5px}
.bk-chipf{height:24px;font-size:11px;padding:0 9px}
.bk-chipf .bk-n{margin-left:4px}

/* ---- 列表批量栏 ---- */
.bk-bulk{
  display:flex;align-items:center;gap:6px;padding:7px 12px;flex:none;
  background:rgba(122,162,247,.10);border-bottom:1px solid rgba(122,162,247,.26);
  font-size:11.5px;color:#cfdcff;
}
.bk-bulk .bk-spacer{flex:1}
.bk-bulk button{
  height:24px;padding:0 8px;border-radius:6px;font-size:11px;font-family:inherit;
  background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:#e6ecff;cursor:pointer;
}
.bk-bulk button:hover{background:rgba(255,255,255,.12)}
.bk-bulk button.danger{color:#ffb4b4;border-color:rgba(220,90,90,.32);background:rgba(220,90,90,.10)}
.bk-bulk b{font-variant-numeric:tabular-nums;color:#fff}

/* ---- 详情：分段、层次 ---- */
.bk-detail{padding:2px 16px 0;gap:14px}
.bk-dsection{gap:10px;padding-top:14px}
.bk-dsection-head{font-size:10px;font-weight:600;letter-spacing:.14em;color:#6f7178}
.bk-label{font-size:10.5px;color:#8e9096;font-weight:500}
.bk-titleinput{font-size:16px;padding:2px 2px 7px;min-height:32px}
.bk-note{min-height:64px}
.bk-attr-grid{gap:10px 12px}
.bk-field{gap:5px}
.bk-back{height:26px;font-size:11.5px}
.bk-footer{min-height:56px;padding:10px 0}
.bk-meta{font-size:11px}

/* ---- 容器内覆盖详情（右栏 / 浮窗 / 窄容器） ---- */
.bk-cover{
  position:absolute;inset:0;z-index:8600;background:var(--bk-bg);container-type:inline-size;
  display:flex;flex-direction:column;min-height:0;
  animation:bk-cover-in .16s ease;
}
@keyframes bk-cover-in{from{opacity:0;transform:translateX(12px)}to{opacity:1;transform:none}}
.bk-cover-bar{
  display:flex;align-items:center;gap:6px;height:44px;padding:0 16px 0 10px;flex:none;
  border-bottom:1px solid var(--bk-line-2);background:rgba(255,255,255,.012);
}
.bk-cover-bar .bk-backbar{
  display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 9px;border-radius:7px;
  background:none;border:none;color:var(--bk-2);font-size:12px;font-family:inherit;cursor:pointer;
}
.bk-cover-bar .bk-backbar:hover{background:var(--bk-hover);color:var(--bk-text)}
.bk-cover-bar .bk-cover-t{
  font-size:12px;color:var(--bk-text);font-weight:600;min-width:0;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.bk-cover-body{flex:1;min-height:0;display:flex;flex-direction:column}
.bk-cover-body .bk-detail{flex:1;min-height:0}

/* ---- 双栏（≥760） ---- */
.bk-split{flex:1;min-height:0;display:flex;min-width:0}
.bk-split-l{
  width:330px;flex:none;min-width:250px;min-height:0;
  display:flex;flex-direction:column;border-right:1px solid var(--bk-line-2);
}
.bk-split-l .bk-list{flex:1;min-height:0}
.bk-split-r{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;background:rgba(255,255,255,.012)}

/* ---- 浮窗：标题栏合并动作 ---- */
.bk-floatwin{border-radius:13px}
.bk-floatwin-bar{height:36px;padding:0 6px 0 10px;gap:6px}
.bk-floatwin-title{font-size:12px}
.bk-floatwin-sub{font-size:10.5px;color:var(--bk-3)}
.bk-floatwin-acts .bk-icon{width:24px;height:24px}

/* 浮窗：标题栏已经写了「标卡」，面板头只留张数和按钮，别重复两行标题 */
.bk-panel:not(.bk-page) .bk-head{min-height:38px;padding:4px 8px 2px}
.bk-panel:not(.bk-page) .bk-headtitle b{display:none}
.bk-panel:not(.bk-page) .bk-headtitle{font-size:11px;color:var(--bk-3)}
/* 右栏/浮窗：标题交给宿主页签，头部只留一行图标工具条 */
/* 详情阅读态 */
.bk-reader{display:flex;flex-direction:column;height:100%;min-height:0}
.bk-cover-body .bk-reader{flex:1;min-height:0}
.bk-reader-bar{display:flex;align-items:center;gap:8px;padding:2px 16px 12px;flex:none}
.bk-reader-bar .bk-spacer{flex:1}
.bk-donebtn{height:26px;padding:0 10px;border-radius:7px;font-size:11.5px;font-family:inherit;cursor:pointer;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10);color:#b9bcc3;transition:background .12s,color .12s}
.bk-donebtn:hover{background:rgba(255,255,255,.10);color:#ecedf0}
.bk-donebtn.on{color:#7ee2a8;border-color:rgba(90,200,140,.35);background:rgba(90,200,140,.10)}
.bk-reader-body{flex:1;min-height:0;overflow:auto;padding:0 14px 4px 16px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.18) transparent}
.bk-reader-title{font-size:20px;font-weight:650;line-height:1.5;margin:2px 0 10px;letter-spacing:-.01em;word-break:break-word}
.bk-reader-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;font-size:11px;color:#8b8d94;margin-bottom:16px}
.bk-reader-meta>span{display:inline-flex;align-items:center;gap:5px}
.bk-reader-use{color:#9fb4e8}
.bk-reader-note{font-size:12.5px;line-height:1.75;color:#c8ccd4;white-space:pre-wrap;word-break:break-word;margin:0 0 14px;padding-left:10px;border-left:2px solid rgba(255,255,255,.10)}
.bk-reader-tags{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:16px}
.bk-reader-src{border-top:1px solid rgba(255,255,255,.07);padding-top:12px}
.bk-reader-srchead{display:flex;align-items:center;justify-content:space-between;font-size:10px;letter-spacing:.12em;color:#6f7178;margin-bottom:8px}
.bk-reader-src pre{margin:0;font-size:12px;line-height:1.8;white-space:pre-wrap;word-break:break-word;color:#b9bcc3;font-family:inherit}
.bk-reader-src pre.clamp{max-height:9.6em;overflow:hidden;-webkit-mask-image:linear-gradient(#000 60%,transparent);mask-image:linear-gradient(#000 60%,transparent)}
.bk-reader-foot{display:flex;align-items:center;gap:14px;padding:12px 16px 2px;border-top:1px solid rgba(255,255,255,.07);flex:none;margin-top:10px}
.bk-reader-foot .bk-spacer{flex:1}
.bk-reader-dim{font-size:10px;color:#5c5f66}
.bk-modal .bk-reader{height:auto;max-height:min(680px,calc(100vh - 210px))}
.bk-cover:has(.bk-reader) > .bk-cover-bar{display:none}
.bk-cover:has(.bk-reader) .bk-reader-bar{padding-top:0;padding-bottom:10px}
.bk-reader-meta .bk-pdot{border-color:#8b8d94}
/* 详情阅读态：全字段常驻 + 滚动 */
.bk-rsec{margin:0 0 16px;padding-top:14px;border-top:1px solid rgba(255,255,255,.06)}
.bk-rsec-head{display:flex;align-items:center;gap:8px;font-size:10px;letter-spacing:.12em;color:#6f7178;margin-bottom:10px}
.bk-rsec-head .bk-link{margin-left:auto;font-size:10.5px;letter-spacing:0}
.bk-rsec-dim{font-size:10px;color:#5c5f66;letter-spacing:0}
.bk-rgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 18px}
.bk-rfield{display:flex;flex-direction:column;gap:3px;min-width:0}
.bk-rlabel{font-size:10px;color:#6f7178;letter-spacing:.02em}
.bk-rvalue{display:flex;align-items:center;gap:6px;font-size:12px;color:#cfd2d8;word-break:break-word;line-height:1.5}
.bk-rfield.empty .bk-rvalue{color:#6f7178}
.bk-rrow{display:flex;align-items:center;gap:8px;margin-top:10px;min-width:0}
.bk-rtoken{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,Consolas,monospace;font-size:10.5px;color:#8b8d94;background:rgba(255,255,255,.04);border-radius:5px;padding:3px 7px}
.bk-rnote{font-size:12.5px;line-height:1.75;color:#c8ccd4;white-space:pre-wrap;word-break:break-word;margin:0;padding-left:10px;border-left:2px solid rgba(255,255,255,.10)}
.bk-rempty{font-size:12px;line-height:1.7;color:#6f7178;margin:0}
.bk-rtags{display:flex;flex-wrap:wrap;gap:5px}
.bk-rsrc{margin:0;font-size:12px;line-height:1.8;white-space:pre-wrap;word-break:break-word;color:#b9bcc3;font-family:inherit;max-height:none;overflow:visible}
.bk-rkids{display:flex;flex-direction:column;gap:4px}
.bk-rkid{display:flex;align-items:center;gap:7px;font-size:12px;color:#b9bcc3;padding:5px 8px;border-radius:6px;background:rgba(255,255,255,.03)}
.bk-rkid-t{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-reader-delq{font-size:11px;color:#e0928f}
/* 详情正文顺序：元信息在前，长原文放最后 */
.bk-reader-body{display:flex;flex-direction:column}
.bk-reader-body>.bk-reader-title{order:0}
.bk-reader-body>.bk-reader-meta{order:0;flex:none}
.bk-reader-body>.bk-rsec:nth-of-type(1){order:1}
.bk-reader-body>.bk-rsec:nth-of-type(2){order:2}
.bk-reader-body>.bk-rsec:nth-of-type(3){order:3}
.bk-reader-body>.bk-rsec:nth-of-type(4){order:7;margin-bottom:0}
.bk-reader-body>.bk-rsec:nth-of-type(5){order:4}
.bk-reader-body>.bk-rsec:nth-of-type(6){order:5}
.bk-reader-body>.bk-rsec:nth-of-type(7){order:6}
@container (max-width: 540px){
  .bk-rgrid{grid-template-columns:1fr}
  .bk-reader-title{font-size:19px}
  .bk-reader-foot{gap:8px;flex-wrap:wrap}
}
.bk-reader .bk-reader-body{padding-bottom:4px}
@container (max-width:520px){.bk-rgrid{grid-template-columns:minmax(0,1fr)}}
/* 设置：滑动开关 + 分组标记 */
.bk-set-row{align-items:center;min-height:42px;padding:9px 0;gap:14px}
.bk-set-row>span:first-child{flex:1;min-width:0;line-height:1.5}
.bk-set-row input[type="checkbox"]{appearance:none;-webkit-appearance:none;flex:none;width:34px;height:20px;border-radius:999px;background:rgba(255,255,255,.13);border:1px solid rgba(255,255,255,.10);position:relative;cursor:pointer;margin:0;transition:background .16s ease,border-color .16s ease}
.bk-set-row input[type="checkbox"]::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#c2c5cc;transition:transform .16s ease,background .16s ease}
.bk-set-row input[type="checkbox"]:checked{background:#3d6fd6;border-color:#3d6fd6}
.bk-set-row input[type="checkbox"]:checked::after{transform:translateX(14px);background:#fff}
.bk-set-row input[type="checkbox"]:focus-visible{outline:2px solid rgba(122,162,247,.5);outline-offset:2px}
.bk-set-group{display:flex;align-items:center;gap:7px}
.bk-set-group::before{content:"";width:3px;height:10px;border-radius:2px;background:rgba(122,162,247,.55)}
.bk-set-group-inline::before{display:none}
.bk-use{background:none;color:#7fd8a8;padding:0}
/* 窄容器：把会话与状态收窄，搜索框留够字 */
@container (max-width:520px){
.bk-sessionwrap{flex:0 1 108px;max-width:108px}
.bk-filtsel{flex:0 0 84px;max-width:84px}
.bk-sessionwrap .bk-select,.bk-filtsel .bk-select{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-bar{gap:6px}
.bk-filtsel .bk-statuspick .bk-select{padding-left:10px;padding-right:6px;gap:4px}
.bk-filtsel{flex:0 0 92px;max-width:92px}
}
/* 列表密度 */
.bk-row{padding:8px 8px 8px 13px;margin:0 0 4px;border-radius:9px;background:rgba(255,255,255,.026);border-color:rgba(255,255,255,.055)}
.bk-row::before{top:8px;bottom:8px;width:2.5px}
.bk-rowmain{gap:3px}
.bk-rowtitle{font-size:13px;line-height:1.42}
.bk-rowmeta{gap:5px;font-size:10.5px;line-height:1.5}
.bk-statustext{display:inline-flex;align-items:center;gap:5px;height:auto;padding:0;border-radius:0;background:none;color:#8b8d94;font-size:10.5px;font-weight:500;letter-spacing:0}
.bk-statustext::before{content:"";width:5px;height:5px;border-radius:50%;background:#5f7fd6;flex:none}
.bk-statustext:hover{background:none;text-decoration:underline}
.bk-statustext.done{background:none;color:#7fd8a8}
.bk-statustext.done::before{background:#37b57c}
.bk-statustext.done:hover{background:none}
.bk-statustext.arch{background:none;color:#9a9ca3}
.bk-statustext.arch::before{background:#565860}
.bk-tagmore{background:rgba(255,255,255,.06);color:#9a9ca3}
.bk-page .bk-row{padding:9px 9px 9px 14px;margin-bottom:5px}
.bk-page .bk-rowtitle{font-size:13.5px}
.bk-rownote{color:#84868d}
.bk-rowact{margin-top:-1px}
/* 工具条一行化 */
.bk-filtsel{display:none;flex:none}
.bk-sessionwrap{order:0}
.bk-bar .bk-filters{padding:0;border-bottom:none;flex-wrap:nowrap;overflow:visible}
.bk-bar{padding:10px 14px 8px}
.bk-page .bk-bar .bk-filters{width:auto;max-width:none;margin:0;padding:0}
.bk-bar .bk-sessionwrap{flex:0 1 200px;min-width:110px}
.bk-bar .bk-search{flex:1 1 160px;min-width:0}
@container (max-width:660px){.bk-bar{flex-wrap:nowrap}.bk-bar .bk-filters{display:none}.bk-filtsel{display:block}.bk-sessionwrap{flex:0 1 124px}.bk-bar .bk-search{flex:1 1 auto;min-width:0}}
@container (max-width:430px){.bk-sessionwrap{flex:0 1 96px}.bk-filtsel{max-width:104px}}
.bk-panel:not(.bk-page) .bk-reader-title{font-size:18px}
.bk-panel:not(.bk-page) .bk-headmain{display:none}
.bk-panel:not(.bk-page) .bk-head{min-height:30px;padding:2px 6px}

/* ---- 悬浮条：更轻、更小 ---- */
.bk-strip{border-radius:11px;padding:6px 9px 8px;gap:5px;background:rgba(24,26,31,.97)}
.bk-strip-top{gap:5px}
.bk-strip-label{font-size:10px;letter-spacing:.08em}
.bk-strip-card{width:140px;border-radius:8px;padding:7px 8px;background:rgba(255,255,255,.045)}
.bk-strip-title{font-size:11.5px;line-height:1.42;min-height:2.84em;-webkit-line-clamp:2}
.bk-strip-meta{font-size:10px;margin-top:2px}
.bk-strip-acts .bk-icon{width:24px;height:24px}
.bk-minipill{
  height:28px;padding:0 10px;border-radius:999px;font-size:10.5px;
  background:rgba(24,26,31,.97);border:1px solid rgba(255,255,255,.14);
  box-shadow:0 6px 18px rgba(0,0,0,.34);
}
.bk-minipill:hover{background:rgba(36,39,47,.99);border-color:rgba(122,162,247,.45)}
.bk-shelf-all{height:26px;font-size:10.5px}

/* ---- 设置：分组更清晰 ---- */
.bk-set-group{margin-top:20px;margin-bottom:2px;font-size:10px;font-weight:600;letter-spacing:.14em;color:#6f7178}
.bk-set-row{min-height:48px;padding:11px 0}
.bk-set-row>span:first-child{font-size:12.5px;gap:1px}
.bk-set-row .bk-hint{font-size:10.5px;line-height:1.5;color:#6f7178}
.bk-set-row:hover>span:first-child{color:var(--bk-text)}
.bk-fold{margin-top:18px}
.bk-fold>summary{font-size:10px;letter-spacing:.12em}

/* ---- 详情模态：560 ---- */
.bk-modal.bk-modal-detail{width:min(560px,calc(100vw - 40px))}
.bk-modal .bk-detail{max-height:min(680px,calc(100vh - 210px))}
.bk-modal{padding:0 16px 16px}
.bk-mhead{height:50px;margin-bottom:10px}
.bk-mhead b{font-size:13.5px}

/* ---- 空态 ---- */
.bk-empty{padding:44px 20px;gap:6px}
.bk-empty b{font-size:13.5px}
.bk-empty span{font-size:11.5px;max-width:280px}
.bk-empty-ico{width:42px;height:42px;border-radius:12px}

/* ---- 搜索命中高亮 ---- */
.bk-hl{background:rgba(240,180,41,.22);color:#ffd88a;border-radius:3px;padding:0 1px}

/* ---- 分段按钮更紧凑 ---- */
.bk-seg{min-height:32px}
.bk-seg button{height:26px;font-size:11.5px}

/* ---- 回收站 ---- */
.bk-trashrow{display:flex;align-items:center;gap:8px;padding:7px 8px;border-radius:8px;background:rgba(255,255,255,.025);border:1px solid rgba(255,255,255,.05);margin-bottom:5px}
.bk-trashrow .t{flex:1;min-width:0;font-size:11.5px;color:#b9bcc3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-decoration:line-through;opacity:.75}
.bk-trashrow .d{flex:none;font-size:10px;color:#6f7178}
.bk-trashrow button{height:22px;padding:0 7px;border-radius:5px;font-size:10.5px;background:none;border:1px solid var(--bk-line);color:var(--bk-2);cursor:pointer;font-family:inherit}
.bk-trashrow button:hover{color:var(--bk-text);background:var(--bk-hover)}

/* ---- 宽容器：详情收成右侧 480 抽屉，列表仍可见 ---- */
@container (min-width:760px){
  .bk-cover{inset:0 0 0 auto;width:560px;border-left:1px solid var(--bk-line-2);box-shadow:-18px 0 34px rgba(0,0,0,.30)}
}
/* ---- 键盘导航 ---- */
.bk-list:focus{outline:none}
.bk-row:focus-visible{outline:2px solid rgba(122,162,247,.55);outline-offset:-2px}
.bk-row{outline:none}
/* ---- 多选态 ---- */
.bk-row.sel .bk-rowtitle{color:#fff}
.bk-row.sel::after{content:"";position:absolute;left:0;top:8px;bottom:8px;width:3px;border-radius:0 2px 2px 0;background:#7aa2f7}

/* 抽屉顶栏：返回键不许被标题挤成两行 */
.bk-cover-bar .bk-backbar{flex:none;white-space:nowrap}
.bk-cover-bar .bk-cover-t{flex:1}
/* 宽容器开抽屉时，列表内容收进左半，别被抽屉硬切断 */
@container (min-width:760px){
  .bk-panel:has(> .bk-cover) .bk-list{padding-right:576px}
  .bk-panel:has(> .bk-cover) .bk-bulk{padding-right:576px;flex-wrap:wrap;row-gap:4px}
  .bk-panel:has(> .bk-cover) .bk-rowmeta .bk-sess{display:none}
}

/* ---- 窄容器 ---- */
@container (max-width:520px){
  .bk-head{padding:8px 10px;min-height:44px}
  .bk-headtitle b{font-size:13px}
  .bk-list{padding:6px 8px 8px}
  .bk-row{padding:8px 7px 8px 12px}
  .bk-detail{padding:2px 12px 0}
}
@container (max-width:400px){
  .bk-rowmeta .bk-sess{display:none}
  .bk-rowact .bk-act[data-act="locate"]{display:none}
}

/* ============================================================
   3.0 统一详情抽屉：所有入口一律右侧滑出，信息全高展示
   ============================================================ */
/* 全局抽屉（会话内标记 / 引用 chip / 悬浮条 / 竖条）：贴右全高 */
.bk-overlay.bk-as-drawer{justify-content:flex-end;align-items:stretch;padding:0}
.bk-modal.bk-drawer{box-sizing:border-box;width:min(640px,calc(100vw - 32px));height:100%;max-height:none;min-width:0;min-height:0;flex:none;border-radius:0;border:none;border-left:1px solid rgba(255,255,255,.10);box-shadow:-24px 0 64px rgba(0,0,0,.55);padding:0 20px 14px;animation:bk-drawer-in .22s cubic-bezier(.32,.72,.28,1)}
@keyframes bk-drawer-in{from{transform:translateX(100%)}to{transform:none}}
.bk-drawer .bk-mhead{height:52px;margin-bottom:6px}
.bk-drawer .bk-mhead b{font-size:13px;color:var(--bk-2);font-weight:600;letter-spacing:.02em}
.bk-modal.bk-drawer .bk-reader{flex:1;min-height:0;height:auto;max-height:none}
.bk-modal.bk-drawer .bk-detail{flex:1;min-height:0;height:auto;max-height:none}
.bk-drawer .bk-mark-body{flex:1;min-height:0;overflow:auto}
@media (prefers-reduced-motion:reduce){.bk-modal.bk-drawer,.bk-cover{animation:none}}

/* 面板内抽屉：窄容器留 28px 列表边 + 压暗，宽容器 620px */
.bk-cover{inset:0 0 0 auto;width:calc(100% - 28px);border-left:1px solid var(--bk-line-2);box-shadow:-18px 0 44px rgba(0,0,0,.42);animation:bk-drawer-in .22s cubic-bezier(.32,.72,.28,1)}
.bk-cover::before{content:"";position:absolute;top:0;bottom:0;right:100%;width:28px;background:rgba(0,0,0,.42)}
@container (min-width:760px){
  .bk-cover{width:620px}
  .bk-panel:has(> .bk-cover) .bk-list{padding-right:656px}
  .bk-panel:has(> .bk-cover) .bk-bulk{padding-right:656px}
}
/* 抽屉顶栏常驻：返回 + 标题 + 关闭，全形态一致 */
.bk-cover:has(.bk-reader) > .bk-cover-bar{display:flex}
.bk-cover-bar{height:48px;padding:0 10px}
.bk-cover-bar .bk-close{margin-left:auto;width:28px;height:28px;flex:none}
.bk-cover-bar .bk-cover-t{color:var(--bk-3);font-size:11.5px;font-weight:500}
.bk-cover:has(.bk-reader) .bk-reader-bar{padding:10px 16px 6px}
.bk-cover .bk-reader-bar{padding:10px 16px 6px}

/* 信息密度：标题收一档、分节间距收紧，同屏看到更多内容 */
.bk-reader-title{font-size:17px;line-height:1.5;margin:0 0 8px}
.bk-panel:not(.bk-page) .bk-reader-title{font-size:16px}
.bk-reader-meta{margin-bottom:12px}
.bk-rsec{margin-bottom:13px;padding-top:12px}
.bk-reader-foot{padding:10px 16px 2px;margin-top:8px}

/* 配色统一：未完成=主题蓝，完成=绿，归档=灰 */
.bk-row::before{background:var(--bk-accent)}
.bk-statustext::before{background:var(--bk-accent)}
.bk-set-row input[type="checkbox"]:checked{background:#3f68d8;border-color:#3f68d8}
.bk-chip-ico{display:inline-flex;align-items:center}
`
			// 内容指纹做版本号：插件热重载后新 JS 不会配上旧 CSS
			let hash = 0;
			for (let i = 0; i < css.length; i += 1) hash = (hash * 31 + css.charCodeAt(i)) | 0;
			const version = css.length.toString(36) + "-" + (hash >>> 0).toString(36);
			let style = document.getElementById(STYLE_ID);
			if (style && style.dataset.v === version) return;
			if (!style) {
				style = document.createElement("style");
				style.id = STYLE_ID;
				document.head.appendChild(style);
			}
			style.dataset.v = version;
			style.textContent = css;
		}

		/* ------------------------------------------------------------- toast */

		function toastHost() {
			let host = document.querySelector(".bk-toast-host");
			if (host === null) {
				host = document.createElement("div");
				host.className = "bk-toast-host";
				host.setAttribute("role", "region");
				host.setAttribute("aria-live", "polite");
				host.setAttribute("aria-label", "标卡提示");
				document.body.appendChild(host);
			}
			return host;
		}

		function toast(text, kind = "ok") {
			const host = toastHost();
			// 最多同时挂三条，旧的一条先让位
			while (host.children.length >= 3) host.firstElementChild.remove();
			const node = document.createElement("div");
			node.className = kind === "error" ? "bk-toast err" : "bk-toast";
			node.setAttribute("role", kind === "error" ? "alert" : "status");
			node.textContent = text;
			host.appendChild(node);
			setTimeout(() => {
				node.classList.add("out");
				setTimeout(() => node.remove(), 260);
			}, kind === "error" ? 3600 : 2400);
		}

		/* ------------------------------------------------------------- window */

		/* 独立窗口用的是宿主右栏的浮窗：同一份界面，可拖到副屏，
		   关掉浮窗就回到右栏，数据始终只有一份。 */
		let pluginCtx = null;

		function nav() {
			if (!pluginCtx) return null;
			for (const read of [
				() => pluginCtx.sidebarRight,
				() => pluginCtx.get?.("sidebarRight"),
				() => pluginCtx.reflect?.get?.("sidebarRight"),
			]) {
				try {
					const value = read();
					if (value && typeof value.openTab === "function") return value;
				} catch {
					/* try the next access path */
				}
			}
			return null;
		}

		function openPanel() {
			// 互斥：面板和悬浮条只留一个
			window.dispatchEvent(new CustomEvent("biaoka:strip-close"));
			const sidebarNav = nav();
			if (!sidebarNav) return false;
			try {
				sidebarNav.openTab(TAB_KIND, { revealIfOpened: true });
				return true;
			} catch (error) {
				console.warn("[biaoka] open panel failed:", error);
				return false;
			}
		}

		// 打开和左栏「标卡」一样的整页
		function openBiaokaPage() {
			// 互斥：整页是最大的容器，打开时收掉浮窗、悬浮条和右栏的标卡页签
			closeFloatWindow();
			window.dispatchEvent(new CustomEvent("biaoka:strip-close"));
			try { closeDockedBiaokaTabs(); } catch { /* 宿主结构变化时忽略 */ }
			try {
				const layout = pluginCtx?.get?.("layout") ?? pluginCtx?.reflect?.get?.("layout");
				if (layout && typeof layout.selectPanel === "function") {
					layout.selectPanel(TAB_KIND);
					return true;
				}
			} catch (error) {
				console.warn("[biaoka] open page failed:", error);
			}
			const navButton = document.querySelector('nav[aria-label="全局面板"] button[aria-label="标卡"]');
			if (navButton) { navButton.click(); return true; }
			return false;
		}

		/* ---------------------------------------------------- custom float */
		// 插件自己的独立窗口：不走宿主的右栏浮层，切会话不会跟着隐藏，
		// 位置/大小/最大化都由自己存，点击不会被宿主重置。
		const floatWin = {
			state: { open: false, sessionId: "", x: 120, y: 80, width: 440, height: 560, maxed: false, prev: null, restoreStrip: false },
			listeners: new Set(),
			get() { return this.state; },
			set(patch) {
				this.state = { ...this.state, ...patch };
				for (const listener of this.listeners) {
					try { listener(this.state); } catch { /* listener gone */ }
				}
			},
			subscribe(listener) {
				this.listeners.add(listener);
				return () => this.listeners.delete(listener);
			},
		};
		let floatWinRoot = null;

		function openFloatWindow(sessionId, options = {}) {
			if (!sessionId) return false;
			// 互斥：独立窗口和悬浮条、右栏页签不同时存在
			window.dispatchEvent(new CustomEvent("biaoka:strip-close"));
			window.dispatchEvent(new CustomEvent("biaoka:strip-suppress", { detail: { on: true } }));
			try { closeDockedBiaokaTabs(); } catch { /* ignore */ }
			if (floatWinRoot === null) {
				const host = document.createElement("div");
				host.className = "bk-floatwin-host";
				document.body.appendChild(host);
				if (typeof reactDom.createRoot === "function") {
					floatWinRoot = reactDom.createRoot(host);
					floatWinRoot.render(h(FloatWindowHost));
				} else {
					reactDom.render(h(FloatWindowHost), host);
					floatWinRoot = { render: node => reactDom.render(node, host), unmount: () => reactDom.unmountComponentAtNode(host) };
				}
			}
			const state = floatWin.get();
			const patch = { open: true, sessionId, restoreStrip: options.restoreStrip === true };
			if (!state.open) {
				const vw = window.innerWidth || 1280;
				const vh = window.innerHeight || 800;
				const width = Math.min(440, vw - 48);
				const height = Math.min(560, vh - 96);
				patch.width = width;
				patch.height = height;
				patch.x = Math.max(16, Math.round((vw - width) / 2));
				patch.y = Math.max(48, Math.round((vh - height) / 2));
				patch.maxed = false;
				patch.prev = null;
			}
			floatWin.set(patch);
			return true;
		}

		function closeFloatWindow() {
			const state = floatWin.get();
			const restore = state.restoreStrip ? state.sessionId : "";
			floatWin.set({ open: false, maxed: false, prev: null, restoreStrip: false });
			window.dispatchEvent(new CustomEvent("biaoka:strip-suppress", { detail: { on: false } }));
			if (restore) {
				window.dispatchEvent(new CustomEvent("biaoka:strip-open", { detail: { sessionId: restore } }));
			}
		}

		// 独立窗口默认居中；这是「打开时」的位置，之后用户拖到哪就留在哪
		function floatRect() {
			const width = 400;
			const height = 520;
			const viewportWidth = window.innerWidth || 1280;
			const viewportHeight = window.innerHeight || 800;
			const w = Math.min(width, viewportWidth - 48);
			const h = Math.min(height, Math.max(200, viewportHeight - 96));
			return {
				x: Math.max(16, Math.round((viewportWidth - w) / 2)),
				y: Math.max(48, Math.round((viewportHeight - h) / 2)),
				width: w,
				height: h,
			};
		}

		// 浮窗标题带未完成数（「标卡3」），不能拿整个 textContent 跟「标卡」比，
		// 否则每点一次「在独立窗口打开」都会再开一个浮窗。
		function floatPanes() {
			return [...document.querySelectorAll("[data-dockkit-float]")].filter(pane => {
				const title = pane.querySelector('[data-slot="sidebar.right.pane.tab.title"]')?.textContent?.trim() ?? "";
				return /^标卡/.test(title);
			});
		}

		// 右栏里（而不是浮窗里）的标卡页签
		function dockedBiaokaHosts() {
			return [...document.querySelectorAll("[data-sidebar-right-tab]")].filter(host => {
				if (host.closest("[data-dockkit-float]")) return false;
				const title = host.querySelector('[data-slot="sidebar.right.pane.tab.title"]')?.textContent?.trim() ?? "";
				return /^标卡/.test(title);
			});
		}

		function closeDockedBiaokaTabs() {
			const sidebarNav = nav();
			for (const host of dockedBiaokaHosts()) {
				const tabId = host.getAttribute("data-sidebar-right-tab");
				if (tabId && typeof sidebarNav?.close === "function") sidebarNav.close(tabId);
			}
		}

		// placeIn 开出来的浮窗用的是宿主默认位置/尺寸，这里改成居中的 400×520
		function centerFloatPane(pane) {
			if (!pane) return;
			const viewportWidth = window.innerWidth || 1280;
			const viewportHeight = window.innerHeight || 800;
			const w = Math.min(400, viewportWidth - 48);
			const h = Math.min(520, Math.max(200, viewportHeight - 96));
			const x = Math.max(16, Math.round((viewportWidth - w) / 2));
			const y = Math.max(48, Math.round((viewportHeight - h) / 2));
			pane.style.setProperty("--dsh-dockkit-float-x", `${x}px`);
			pane.style.setProperty("--dsh-dockkit-float-y", `${y}px`);
			pane.style.setProperty("--dsh-dockkit-float-width", `${w}px`);
			pane.style.setProperty("--dsh-dockkit-float-height", `${h}px`);
		}

		function centerNewFloat() {
			let tries = 0;
			const tick = () => {
				const pane = floatPanes()[0];
				if (pane) { centerFloatPane(pane); return; }
				if (tries++ < 10) setTimeout(tick, 80);
			};
			tick();
		}

		// 头部入口直接开浮窗：不经过右栏，右栏也不会展开
		function openFloatDirect() {
			const sidebarNav = nav();
			if (!sidebarNav || typeof sidebarNav.placeIn !== "function") return false;
			if (floatPanes().length > 0) return true;
			const sessionId = sidebarNav.mounted?.getSnapshot?.();
			const actions = sessionId ? sidebarNav.actionsFor?.(sessionId) : undefined;
			if (!sessionId || !actions) return false;
			// 右栏里已经有标卡页签且右栏是展开的：把这一个浮出来，避免两份
			if (dockedBiaokaHosts().length > 0 && sidebarNav.isExpanded?.() === true) {
				return openFloating();
			}
			closeDockedBiaokaTabs();
			const address = `sidebar://${TAB_KIND}`;
			const claim = { kind: TAB_KIND, contentId: address, title: "标卡" };
			try {
				sidebarNav.placeIn(sessionId, actions, claim, address, "float", undefined);
				centerNewFloat();
				return true;
			} catch (error) {
				console.warn("[biaoka] direct float failed:", error);
				return false;
			}
		}

		function hasFloatPane() {
			return floatPanes().length > 0;
		}

		// 历史遗留的多余浮窗：保留一个，其余关掉
		function closeExtraFloatPanes(keep) {
			const sidebarNav = nav();
			for (const pane of floatPanes()) {
				if (pane === keep) continue;
				const tabId = pane.getAttribute("data-dockkit-content");
				if (tabId && typeof sidebarNav?.close === "function") sidebarNav.close(tabId);
			}
		}

		function openFloating() {
			const sidebarNav = nav();
			if (!sidebarNav) return false;
			// 已经有一个标卡浮窗了就不再开第二个，顺手收掉多余的
			const existing = floatPanes();
			if (existing.length > 0) {
				closeExtraFloatPanes(existing[0]);
				return true;
			}
			try {
				sidebarNav.openTab(TAB_KIND, { revealIfOpened: true });
				const record = sidebarNav.active?.();
				if (!record || record.kind !== TAB_KIND) return false;
				sidebarNav.float?.(record.id, floatRect());
				return true;
			} catch (error) {
				console.warn("[biaoka] float failed:", error);
				return false;
			}
		}

		// 浮窗最大化：直接压 inline 尺寸（宿主用 CSS 变量管常规尺寸，inline 优先级更高）。
		// 还原时把这些属性删掉，宿主变量重新生效。

		function isFloatMaxed() {
			const section = document.querySelector("[data-dockkit-float]");
			return section?.dataset?.bkMax === "1";
		}

		// 「最大化」铺满会话区，而不是盖住左栏和应用标题栏：
		// 左边从对话滚动区的左边界起，顶部让出 56px，右侧/底部各留 12px。
		function floatWorkspaceRect() {
			const scroller = document.querySelector("[data-conversation-scroll]");
			const left = scroller ? scroller.getBoundingClientRect().left : 296;
			const x = Math.max(16, Math.round(left) + 8);
			const y = 56;
			return {
				x,
				y,
				width: Math.max(320, window.innerWidth - x - 12),
				height: Math.max(240, window.innerHeight - y - 12),
			};
		}

		function setFloatMaxed(on) {
			const section = document.querySelector("[data-dockkit-float]");
			if (!section) return false;
			if (on) {
				const rect = floatWorkspaceRect();
				section.dataset.bkMax = "1";
				section.style.setProperty("left", `${rect.x}px`, "important");
				section.style.setProperty("top", `${rect.y}px`, "important");
				section.style.setProperty("width", `${rect.width}px`, "important");
				section.style.setProperty("height", `${rect.height}px`, "important");
			} else {
				delete section.dataset.bkMax;
				for (const prop of ["left", "top", "width", "height"]) section.style.removeProperty(prop);
			}
			return true;
		}

		function dockPanel(paneId) {
			const sidebarNav = nav();
			if (!sidebarNav || !paneId) return false;
			try {
				sidebarNav.dock?.(paneId);
				return true;
			} catch (error) {
				console.warn("[biaoka] dock failed:", error);
				return false;
			}
		}

		/* ----------------------------------------------------------- composer */

		/* 宿主把 inputActions 交给每个会话内插槽；卡片架常驻在会话头部，
		   所以它是稳定的引用入口，面板和浮层共用它把引用送进输入框。 */
		let composer = null;
		let composerSessionId = null;
		// codec 能不能用：宿主有 inputTriggers 才插 chip，没有就退回文本记号
		let referenceCodecReady = false;
		// 卡片 id -> 输入框里那串记号；发送时 chip 靠它还原成宿主认识的格式
		const chipTokens = new Map();

		function useComposer(props) {
			useEffect(() => {
				if (props.inputActions) composer = props.inputActions;
				if (props.sessionId) composerSessionId = props.sessionId;
				return () => { /* 卸载不置空：面板可能比卡片架晚卸载 */ };
			}, [props.inputActions, props.sessionId]);
		}

		// 卡片列表/总览加载后记住每张卡的记号，发送时就不必再查网络
		function rememberChipTokens(anchors) {
			for (const card of anchors || []) {
				if (card?.anchorId) chipTokens.set(card.anchorId, tokenFor(card));
			}
		}

		function chipLabel(token, fallback) {
			const match = /^\[\[(?:([^\]\n]{1,80})[|｜])?((?:a_[a-z0-9]{6,12})|(?:m_[A-Za-z0-9_-]{1,80}))\]\]$/.exec(String(token || "").trim());
			if (match && match[1]) return match[1];
			for (const entry of cache.values()) {
				const card = (entry.anchors || []).find(item => item.anchorId === fallback);
				if (card) return plainTitle(card.title, 24) || fallback;
			}
			return fallback;
		}

		/* 直接插宿主的原子引用 chip：输入框里只显示卡名，发送时由 codec 还原成记号。
		   触发入口不经过 @：详情页、列表行、拖进输入框都走这里。 */
		function insertChipToComposer(anchorId, token, source = "标卡") {
			try {
				const ctx = pluginCtx;
				if (!ctx || !composer || !composerSessionId) return false;
				const conversation = ctx.get("conversation") || ctx.conversation;
				const sessions = ctx.get("sessions") || ctx.sessions;
				if (!conversation || !sessions) return false;
				const actx = sessions.scope?.(composerSessionId);
				if (!actx) return false;
				const input = conversation.input?.for?.(actx);
				if (!input || typeof input.insertReference !== "function") return false;
				chipTokens.set(anchorId, token);
				const reference = {
					source,
					ref: anchorId,
					label: chipLabel(token, anchorId),
					clipboardText: token,
				};
				// span 带 revision；草稿刚变过时重抓一次，仍失败就让调用方退回文本记号
				for (let attempt = 0; attempt < 2; attempt += 1) {
					const span = composer.captureInsertion();
					if (span === undefined || span === null) return false;
					if (input.insertReference(reference, span) === true) return true;
				}
			} catch (error) {
				console.warn("[biaoka] chip insert failed:", error);
			}
			return false;
		}

		function quoteToComposer(anchorId, token) {
			if (!composer) return false;
			const text = token || `[[${anchorId}]]`;
			if (referenceCodecReady && insertChipToComposer(anchorId, text)) return true;
			try {
				const span = composer.captureInsertion();
				if (span === undefined || span === null) return false;
				return composer.insertText(`${text} `, span) === true;
			} catch {
				return false;
			}
		}

		// 没建卡的消息引用：chip 源单独一个，图标和卡片区分开
		function insertMessageRefToComposer(messageId, title) {
			if (!composer || !messageId) return false;
			const ref = `m_${messageId}`;
			const token = messageToken(title, messageId);
			chipTokens.set(ref, token);
			if (referenceCodecReady && insertChipToComposer(ref, token, "标卡引用")) return true;
			return insertPlainTextToComposer(`${token} `);
		}

		function messageRefTokenFor(messageId, title) {
			return messageToken(title, messageId);
		}

		function insertPlainTextToComposer(text) {
			if (!text) return true;
			try {
				const span = composer.captureInsertion();
				if (span === undefined || span === null) return false;
				return composer.insertText(text, span) === true;
			} catch {
				return false;
			}
		}

		/* 粘贴进来的 [[标题｜id]] 也要变成 chip：按记号切开，文本和 chip 依次插入。
		   只有一个记号时就是「复制标记 → 粘贴」这条路径。 */
		function pasteTokensToComposer(text) {
			TOKEN_RE.lastIndex = 0;
			const matches = [...text.matchAll(TOKEN_RE)];
			if (matches.length === 0) return false;
			let cursor = 0;
			let ok = true;
			for (const match of matches) {
				const before = text.slice(cursor, match.index);
				if (before && !insertPlainTextToComposer(before)) ok = false;
				const anchorId = match[2];
				const isMessage = anchorId.startsWith("m_");
				const source = isMessage ? "标卡引用" : "标卡";
				const card = isMessage ? undefined : findCardById(anchorId);
				const token = isMessage
					? messageToken((match[1] || "").replace(/^引用[：:]\s*/, ""), anchorId.slice(2))
					: (card ? tokenFor(card) : (match[1] ? `[[${match[1]}｜${anchorId}]]` : `[[${anchorId}]]`));
				if (!insertChipToComposer(anchorId, token, source)) {
					if (!insertPlainTextToComposer(`${token} `)) ok = false;
				}
				cursor = match.index + match[0].length;
			}
			const after = text.slice(cursor);
			if (after && !insertPlainTextToComposer(after)) ok = false;
			return ok;
		}

		function onPasteTokens(event) {
			const target = event.target;
			if (!(target instanceof Element) || target.closest("[data-composer-input]") === null) return;
			if (!composer || !referenceCodecReady) return;
			const text = event.clipboardData?.getData("text/plain") ?? "";
			if (!text || text.indexOf("[[") === -1) return;
			TOKEN_RE.lastIndex = 0;
			if (!TOKEN_RE.test(text)) return;
			TOKEN_RE.lastIndex = 0;
			event.preventDefault();
			event.stopPropagation();
			if (!pasteTokensToComposer(text)) {
				try { document.execCommand("insertText", false, text); } catch { /* best effort */ }
			}
		}

		/* 引用源：主要作用不是菜单，而是给宿主的 codec 注册一个把 chip 还原成记号的入口。
		   开关打开时才挂到 @ 上并给出候选；默认挂到 / 上且没有候选，@ 菜单里完全看不到标卡。 */
		let inputTriggersService = null;
		let refSourceDispose = null;
		let refSourceTrigger = null;
		let messageRefSourceDispose = null;

		function refMenuEnabled() {
			return readPref(REF_MENU_KEY, "false") === "true";
		}

		function findCardById(anchorId) {
			for (const entry of cache.values()) {
				const card = (entry.anchors || []).find(item => item.anchorId === anchorId);
				if (card) return card;
			}
			return (overview.anchors || []).find(item => item.anchorId === anchorId);
		}

		function BiaokaRefIcon() {
			return h("svg", { viewBox: "0 0 16 16", fill: "none", "aria-hidden": true },
				h("path", {
					d: "M4 2.75h8a.75.75 0 0 1 .75.75v10.1a.4.4 0 0 1-.62.34L8 11.2l-4.13 2.74a.4.4 0 0 1-.62-.34V3.5A.75.75 0 0 1 4 2.75Z",
					stroke: "currentColor",
					strokeWidth: 1.4,
					strokeLinejoin: "round",
				}));
		}

		function makeRefSource(trigger) {
			return {
				trigger,
				name: "标卡",
				order: -10,
				candidates: async (session, req) => {
					if (!refMenuEnabled() || trigger !== "@") return [];
					if (req.signal?.aborted) return [];
					const entry = cache.get(session.sessionId);
					if (entry?.loaded !== true) {
						try {
							await load(session.sessionId);
						} catch {
							return [];
						}
					}
					if (req.signal?.aborted) return [];
					const query = req.query.trim().toLowerCase();
					const cards = (cache.get(session.sessionId)?.anchors || [])
						.filter(card => {
							if (!query) return true;
							const haystack = [card.title, card.note, ...(Array.isArray(card.tags) ? card.tags : [])].join(" ").toLowerCase();
							return haystack.includes(query);
						})
						.sort(byManual)
						.slice(0, 20);
					return cards.map(card => ({
						name: card.anchorId,
						label: plainTitle(card.title, 60) || card.anchorId,
						description: Number.isFinite(Number(card.turn)) ? `第 ${card.turn} 轮` : "标卡",
						icon: BiaokaRefIcon,
						value: card.anchorId,
					}));
				},
				onPick(pick) {
					const card = findCardById(pick.candidate.value || pick.candidate.name);
					if (!card) return undefined;
					const token = tokenFor(card);
					chipTokens.set(card.anchorId, token);
					return {
						insert: {
							source: "标卡",
							ref: card.anchorId,
							label: plainTitle(card.title, 24) || card.anchorId,
							clipboardText: token,
						},
					};
				},
				openReference(session, reference) {
					const card = findCardById(reference.ref);
					if (!card) return false;
					window.dispatchEvent(new CustomEvent("biaoka:open-card", {
						detail: {
							sessionId: card.sessionId ?? session.sessionId,
							anchorId: card.anchorId,
						},
					}));
					return true;
				},
				codec: {
					clipboardText: ref => chipTokens.get(ref) || `[[${ref}]]`,
					serialize: ref => Promise.resolve(chipTokens.get(ref) || `[[${ref}]]`),
				},
			};
		}

		// 消息引用用单独的源：chip 图标/样式和卡片分开，codec 只负责还原 m_ 记号
		function makeMessageRefSource() {
			return {
				trigger: "/",
				name: "标卡引用",
				order: 999,
				showGroupTitle: false,
				candidates: async () => [],
				openReference(session, reference) {
					const messageId = String(reference?.ref || "").replace(/^m_/, "");
					if (!messageId) return false;
					post("locate", { sessionId: session.sessionId, messageId })
						.then(payload => { revealTurn(payload.turn, true); })
						.catch(() => toast("原消息不在当前窗口", "error"));
					return true;
				},
				codec: {
					clipboardText: ref => chipTokens.get(ref) || `[[引用｜${ref}]]`,
					serialize: ref => Promise.resolve(chipTokens.get(ref) || `[[引用｜${ref}]]`),
				},
			};
		}

		function syncRefSource() {
			if (!inputTriggersService) return;
			const trigger = refMenuEnabled() ? "@" : "/";
			if (refSourceDispose !== null && refSourceTrigger === trigger) return;
			try { refSourceDispose?.(); } catch { /* already gone */ }
			refSourceDispose = null;
			refSourceTrigger = trigger;
			try {
				refSourceDispose = inputTriggersService.registerSource(makeRefSource(trigger));
				referenceCodecReady = true;
			} catch (error) {
				referenceCodecReady = false;
				console.warn("[biaoka] reference source failed:", error);
			}
		}

		/* ------------------------------------------------------------- store */

		const cache = new Map();
		// 宿主设置与历史补扫状态：面板、详情、设置都从这里读
		let retentionDays = 90;
		let backfillState = null;
		const loadSeq = new Map();
		let overviewSeq = 0;
		const listeners = new Set();
		const scopedListeners = new Map();

		function notify(sessionId) {
			// 按会话分发：一次 load 只唤醒看着这个会话的组件，
			// 否则每写一张卡，全窗口所有标卡订阅者都要重渲染一遍。
			if (sessionId) {
				const scoped = scopedListeners.get(sessionId);
				if (scoped) for (const listener of Array.from(scoped)) {
					try { listener(); } catch { /* one broken subscriber must not stop the rest */ }
				}
			}
			for (const listener of Array.from(listeners)) {
				try { listener(); } catch { /* one broken subscriber must not stop the rest */ }
			}
		}

		async function request(action, options) {
			// 宿主卡住时不能永久转圈：15 秒超时，交给 friendlyError 说人话
			const response = await fetch(`${API}/${action}`, { ...options, signal: AbortSignal.timeout(15000) });
			const payload = await response.json().catch(() => ({ ok: false, error: "response is not JSON" }));
			if (!payload || payload.ok !== true) throw new Error(payload?.error ?? `HTTP ${response.status}`);
			return payload;
		}

		// 跨窗口同步：同一台机器的其它 DSH 窗口写完卡后广播，这里即时刷新
		const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("dsh-biaoka") : null;

		async function post(action, body) {
			let payload = body;
			const sid = body?.sessionId;
			// 卡片级乐观锁：带上编辑所依据的版本号，服务端发现版本变了就拦截
			if ((action === "update" || action === "delete") && sid && body?.anchorId) {
				const base = (cache.get(sid)?.anchors ?? []).find(card => card.anchorId === body.anchorId)?.updatedAt;
				if (base) payload = { ...body, baseUpdatedAt: base };
			}
			try {
				const result = await request(action, {
					method: "POST",
					headers: { "content-type": "application/json", "x-biaoka-client": "1" },
					body: JSON.stringify(payload),
				});
				if (action === "create" || action === "update" || action === "delete" || action === "reorder" || action === "restore") {
					channel?.postMessage({ sessionId: sid || "" });
				}
				return result;
			} catch (failure) {
				// 版本冲突：立刻拉最新数据，界面不再停留在旧版本上
				if (sid && /其它窗口/.test(String(failure?.message ?? failure))) refreshCard(sid).catch(() => {});
				throw failure;
			}
		}

		// 宿主选择器适配器：构建哈希类名（如 an3WzG_tab）随 DSH 升级会变，
		// 一律走「稳定属性/通配」主路径，哈希只做最后兜底；升级后只改这里。
		const hostAdapter = {
			chatTab() {
				return [...document.querySelectorAll('button[class*="_tab"]')].find(tab => tab.innerText.trim() === "对话")
					?? document.querySelector("button.an3WzG_tab");
			},
			conversationScroll() {
				return document.querySelector("[data-conversation-scroll]");
			},
			selectedSessionRow() {
				return document.querySelector('[data-row-key][aria-selected="true"]');
			},
		};

		// 当前正在看的会话：从左栏选中的行读，比层层传参可靠
		function currentSessionId() {
			const row = hostAdapter.selectedSessionRow();
			const key = row?.getAttribute("data-row-key") ?? "";
			return key.startsWith("session:") ? key.slice("session:".length) : undefined;
		}

		// 切到目标会话再定位到某一轮；引用记录和卡片来源共用
		// 只切会话，不要求轮次；引用记录里可能只有 messageId，轮次要等切完再查
		async function focusSession(target) {
			// 标卡页签是独立 view：先切回「对话」，否则会话正文根本没挂载，定位不到轮次
			if (document.body.classList.contains("bk-biaoka-view-on")) {
				hostAdapter.chatTab()?.click();
				await new Promise(resolve => setTimeout(resolve, 300));
			}
			const here = currentSessionId();
			const hasSurface = document.querySelector("[data-conversation-scroll]") !== null;
			if (!target || (hasSurface && target === here)) return true;
			const row = document.querySelector(`[data-row-key="session:${target}"]`);
			if (!row) return false;
			row.click();
			// 等新会话真的挂上来：左栏选中它、滚动区在、并且已经有轮次行
			for (let step = 0; step < 48; step += 1) {
				await new Promise(resolve => setTimeout(resolve, 150));
				const selected = document.querySelector('[data-row-key][aria-selected="true"]')?.getAttribute("data-row-key");
				if (selected !== `session:${target}`) continue;
				if (!document.querySelector("[data-conversation-scroll]")) continue;
				if (document.querySelectorAll("[data-chat-turn]").length === 0) continue;
				await new Promise(resolve => setTimeout(resolve, 250));
				return true;
			}
			return false;
		}

		// 切到目标会话再定位到某一轮；引用记录和卡片来源共用
		async function revealInSession(target, turn, preferReply = false) {
			if (!(await focusSession(target))) return false;
			if (!(Number(turn) > 0)) return false;
			return revealTurn(Number(turn), preferReply);
		}
		// 卡片可能在别的会话里：先切到那个会话，再按轮定位
		async function revealCardTurn(card, sessionHint) {
			const here = sessionHint ?? currentSessionId();
			const target = card.sessionId ?? here;
			const preferReply = card.range !== "question" && card.bindKind !== "user";
			return revealInSession(target, card.turn, preferReply);
		}

		// 定位到某一轮。会话正文是虚拟列表：一轮里有很多行（过程行高度为 0），
		// 只挂载视口附近的轮次，而且容器会吞掉 smooth 滚动，所以一律 instant，
		// 远处的一轮先按已挂载行的平均高度跳过去，等它挂载后再精确居中。
		function turnRows() {
			return [...document.querySelectorAll("[data-chat-turn]")]
				.map(row => ({
					row,
					turn: Number(row.getAttribute("data-chat-turn")),
					height: row.getBoundingClientRect().height,
				}))
				.filter(item => Number.isSafeInteger(item.turn));
		}

		function flashRow(element) {
			if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
			try {
				element.animate([
					{ backgroundColor: "rgba(91,131,232,.18)" },
					{ backgroundColor: "transparent" },
				], { duration: 1500 });
			} catch {
				/* animation is a nicety */
			}
		}

		// 与宿主自己的「跳到某一轮」一致：行顶对齐滚动区顶部，留 24px 内边距。
		// 一轮往往比视口还高，居中会把开头（提问）切掉。
		function centerRow(scroller, element) {
			const rowBox = element.getBoundingClientRect();
			const scrollerBox = scroller.getBoundingClientRect();
			const target = scroller.scrollTop + (rowBox.top - scrollerBox.top) - 24;
			scroller.scrollTo({ top: Math.max(0, target), behavior: "instant" });
		}

		async function revealTurn(turn, preferReply = false) {
			const scroller = document.querySelector("[data-conversation-scroll]");
			if (!scroller) return false;
			for (let step = 0; step < 16; step += 1) {
				const rows = turnRows();
				if (rows.length === 0) return false;
				const mine = rows.filter(item => item.turn === turn);
				if (mine.length > 0) {
					// 优先落在有高度的那一行，零高度的是折叠的过程行
					if (preferReply) {
						// 长轮次里回复在最底下：先到这一轮开头，再按屏向下走，
						// 直到轮次尾部挂上来，取尾部上面最后一个 assistant-step。
						centerRow(scroller, mine[0].row);
						await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
						const step = Math.max(240, Math.round(scroller.clientHeight * 0.75));
						for (let attempt = 0; attempt < 24; attempt += 1) {
							const late = turnRows().filter(item => item.turn === turn);
							const tail = late.find(item => item.row.getAttribute("data-chat-flow-kind") === "turn-tail");
							if (tail) {
								const tailTop = tail.row.getBoundingClientRect().top;
								const reply = [...late].reverse().find(item => item.row.getAttribute("data-chat-flow-kind") === "assistant-step" && item.height > 20 && item.row.getBoundingClientRect().top < tailTop)
									?? [...late].reverse().find(item => item.height > 20 && item.row.getBoundingClientRect().top < tailTop)
									?? tail;
								centerRow(scroller, reply.row);
								flashRow(reply.row);
								return true;
							}
							const before = scroller.scrollTop;
							scroller.scrollTo({ top: before + step, behavior: "instant" });
							await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
							if (Math.abs(scroller.scrollTop - before) < 2) break;
						}
					}
					const target = preferReply
						? ([...mine].reverse().find(item => item.row.getAttribute("data-chat-flow-kind") === "assistant-step" && item.height > 20)
							?? [...mine].reverse().find(item => item.height > 20)
							?? mine[0])
						: (mine.find(item => item.height > 20) ?? mine[0]);
					centerRow(scroller, target.row);
					flashRow(target.row);
					return true;
				}
				const first = rows[0].turn;
				const last = rows[rows.length - 1].turn;
				const top = rows[0].row.getBoundingClientRect().top;
				const bottom = rows[rows.length - 1].row.getBoundingClientRect().bottom;
				const perTurn = last > first ? Math.max(8, (bottom - top) / (last - first)) : 48;
				const delta = turn < first
					? Math.min(-40, (turn - first) * perTurn)
					: Math.max(40, (turn - last) * perTurn);
				const before = scroller.scrollTop;
				scroller.scrollTo({ top: Math.max(0, before + delta), behavior: "instant" });
				await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
				// 已经到顶或到底：这一轮确实不在当前会话里
				if (Math.abs(scroller.scrollTop - before) < 2) return false;
			}
			return false;
		}

		async function exportSession(sessionId, all) {
			const payload = await request(all
				? "export?scope=all"
				: `export?sessionId=${encodeURIComponent(sessionId)}`);
			const markdown = String(payload.markdown ?? "");
			if (typeof window.showSaveFilePicker === "function") {
				try {
					const handle = await window.showSaveFilePicker({
						suggestedName: all ? "标卡-全部.md" : `标卡-${String(sessionId).slice(-8)}.md`,
						types: [{ description: "Markdown", accept: { "text/markdown": [".md"] } }],
					});
					const writable = await handle.createWritable();
					await writable.write(markdown);
					await writable.close();
					return "saved";
				} catch (error) {
					if (error?.name === "AbortError") return "cancelled";
					throw error;
				}
			}
			await navigator.clipboard.writeText(markdown);
			return "copied";
		}

		async function load(sessionId) {
			if (!sessionId) return [];
			const seq = (loadSeq.get(sessionId) || 0) + 1;
			loadSeq.set(sessionId, seq);
			try {
				const payload = await request(`list?sessionId=${encodeURIComponent(sessionId)}`);
				if (loadSeq.get(sessionId) !== seq) return cache.get(sessionId)?.anchors ?? [];
				if (Number.isFinite(Number(payload.retentionDays))) retentionDays = Number(payload.retentionDays);
				if (payload.backfill) backfillState = payload.backfill;
				cache.set(sessionId, { anchors: Array.isArray(payload.anchors) ? payload.anchors : [], deleted: Array.isArray(payload.deleted) ? payload.deleted : [], loaded: true, error: "" });
				rememberChipTokens(payload.anchors);
				rememberChipTokens(payload.deleted);
				notify(sessionId);
				return cache.get(sessionId).anchors;
			} catch (failure) {
				if (loadSeq.get(sessionId) !== seq) return cache.get(sessionId)?.anchors ?? [];
				const previous = cache.get(sessionId);
				cache.set(sessionId, { anchors: previous?.anchors ?? [], deleted: previous?.deleted ?? [], loaded: previous?.loaded === true, error: String(failure?.message || failure) });
				notify(sessionId);
				throw failure;
			}
		}

		function useStore(sessionId) {
			const [, force] = useState(0);
			useEffect(() => {
				const listener = () => force(value => value + 1);
				if (sessionId) {
					let scoped = scopedListeners.get(sessionId);
					if (!scoped) {
						scoped = new Set();
						scopedListeners.set(sessionId, scoped);
					}
					scoped.add(listener);
				} else {
					listeners.add(listener);
				}
				if (sessionId && cache.get(sessionId)?.loaded !== true) {
					load(sessionId).catch(error => console.warn("[biaoka] list failed:", error));
				}
				return () => {
					listeners.delete(listener);
					if (sessionId) {
						const scoped = scopedListeners.get(sessionId);
						if (scoped) {
							scoped.delete(listener);
							if (scoped.size === 0) scopedListeners.delete(sessionId);
						}
					}
				};
			}, [sessionId]);
			const entry = cache.get(sessionId);
			// 同一个 cache 条目产出同一个对象：下游 useMemo/effect 的依赖才稳定
			return useMemo(() => ({
				anchors: entry?.anchors ?? [],
				deleted: entry?.deleted ?? [],
				loaded: entry?.loaded === true,
				error: entry?.error ?? "",
			}), [entry]);
		}

		function useAnchors(sessionId) {
			return useStore(sessionId).anchors;
		}

		/* ----------------------------------------------------------- overview */

		// 跨会话总览：一次拿到所有会话里的卡片 + 会话标题。
		// 只在「全部会话」作用域下按需加载，切回当前会话不额外请求。
		let overview = { anchors: [], deleted: [], sessions: [], loaded: false, error: "" };
		const overviewListeners = new Set();

		function notifyOverview() {
			for (const listener of overviewListeners) {
				try { listener(); } catch { /* listener already gone */ }
			}
		}

		async function loadOverview() {
			const seq = ++overviewSeq;
			try {
				const payload = await request("overview");
				if (seq !== overviewSeq) return overview;
				if (Number.isFinite(Number(payload.retentionDays))) retentionDays = Number(payload.retentionDays);
				if (payload.backfill) backfillState = payload.backfill;
				overview = {
					anchors: Array.isArray(payload.anchors) ? payload.anchors : [],
					deleted: Array.isArray(payload.deleted) ? payload.deleted : [],
					sessions: Array.isArray(payload.sessions) ? payload.sessions : [],
					loaded: true,
					error: "",
				};
			} catch (failure) {
				if (seq !== overviewSeq) return overview;
				overview = { ...overview, error: String(failure?.message || failure) };
				notifyOverview();
				throw failure;
			}
			notifyOverview();
			return overview;
		}

		function useOverview(enabled) {
			const [, force] = useState(0);
			useEffect(() => {
				if (!enabled) return undefined;
				const listener = () => force(value => value + 1);
				overviewListeners.add(listener);
				if (!overview.loaded) loadOverview().catch(() => { /* error surfaces in the panel */ });
				return () => { overviewListeners.delete(listener); };
			}, [enabled]);
			return overview;
		}

		// 写完一张卡后两个缓存都要刷新，否则「全部会话」里看不到刚做的改动
		async function refreshCard(sessionId) {
			await load(sessionId).catch(() => {});
			if (overview.loaded) await loadOverview().catch(() => {});
		}

		function relativeTime(value) {
			const time = Date.parse(value ?? "");
			if (!Number.isFinite(time)) return "";
			const diff = Date.now() - time;
			if (diff < 60_000) return "刚刚";
			if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
			if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
			if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
			const date = new Date(time);
			return `${date.getMonth() + 1}月${date.getDate()}日`;
		}

		function shortSession(sessionId) {
			return String(sessionId ?? "").replace(/^session-/, "").slice(0, 8);
		}

		// 总览里缓存着会话标题；详情里的引用记录只存 id，标题尽量从这里补
		function sessionTitleOfId(sessionId) {
			const row = overview.sessions.find(item => item.sessionId === sessionId);
			if (row?.title) return row.title;
			// 还没建卡的会话不在总览里：左栏行首就是标题，读不到就退回短 id
			const label = document.querySelector(`[data-row-key="session:${sessionId}"]`)?.innerText?.trim().split(String.fromCharCode(10))[0];
			return label || "";
		}

		function absoluteTime(value) {
			const time = Date.parse(value ?? "");
			if (!Number.isFinite(time)) return "";
			const date = new Date(time);
			const pad = number => String(number).padStart(2, "0");
			return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
		}
		function retentionText(days = retentionDays) {
			if (!days) return "永久";
			if (days === 365) return "1 年";
			if (days === 1095) return "3 年";
			return `${days} 天`;
		}

		function retentionKeepText(days = retentionDays) {
			return days ? `删除后 ${retentionText(days)}内仍保留在引用里` : "删除后仍永久保留在引用里";
		}

		function retentionTail(days = retentionDays) {
			return days ? "，到期彻底清理" : "，不会自动清理";
		}

		function formatBytes(bytes) {
			const value = Number(bytes) || 0;
			if (value < 1024) return `${value} B`;
			if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
			if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
			return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`;
		}

		function refreshAllCards() {
			for (const id of cache.keys()) load(id).catch(() => { /* keep the last copy */ });
			if (overview.loaded) loadOverview().catch(() => { /* error surfaces in the panel */ });
		}


		const byNewest = (left, right) =>
			String(right.createdAt ?? "").localeCompare(String(left.createdAt ?? ""));

		// 上级在前、下级缩进；按创建时间新到旧；成环的卡片兜底当根节点
		// 同一层里：手动排过序的按 order，没排过的排后面按创建时间；新卡自然落在底部
		function byManual(a, b) {
			const ao = Number.isFinite(Number(a.order)) ? Number(a.order) : Number.MAX_SAFE_INTEGER;
			const bo = Number.isFinite(Number(b.order)) ? Number(b.order) : Number.MAX_SAFE_INTEGER;
			if (ao !== bo) return ao - bo;
			return byNewest(a, b);
		}

		function orderedCards(cards) {
			const byId = new Map(cards.map(card => [card.anchorId, card]));
			const children = new Map();
			const roots = [];
			for (const card of cards) {
				const parent = card.parentId ? byId.get(card.parentId) : undefined;
				if (parent && parent.anchorId !== card.anchorId) {
					if (!children.has(parent.anchorId)) children.set(parent.anchorId, []);
					children.get(parent.anchorId).push(card);
				} else {
					roots.push(card);
				}
			}
			const out = [];
			const seen = new Set();
			const walk = (card, depth) => {
				if (seen.has(card.anchorId)) return;
				seen.add(card.anchorId);
				out.push({ card, depth });
				for (const kid of (children.get(card.anchorId) ?? []).sort(byManual)) walk(kid, depth + 1);
			};
			for (const card of roots.sort(byManual)) walk(card, 0);
			for (const card of cards) walk(card, 0);
			return out;
		}

		/* ----------------------------------------------------------- helpers */

		const RANGE_LABEL = { question: "问题", reply: "回复", both: "问题和回复" };
		const STATUS_DOT = { open: "", done: "done", arch: "arch" };
		const STATUS_LABEL = { open: "未完成", done: "已完成", arch: "已归档" };

		function descendantsOf(anchors, id) {
			const out = [];
			const walk = parentId => {
				for (const card of anchors) {
					if (card.parentId === parentId) {
						out.push(card);
						walk(card.anchorId);
					}
				}
			};
			walk(id);
			return out;
		}

		/* ----------------------------------------------------------- details */

		/* 深色下拉：替掉原生 select 的浅色系统菜单；支持方向键、Enter、Esc、点外面关闭 */
		/* 深色下拉：替掉原生 select 的浅色系统菜单；支持方向键、Enter、Esc、点外面关闭 */
		function SelectMenu(props) {
			const { value, options, onChange, ariaLabel, disabled, className, renderValue, minWidth = 160 } = props;
			const [open, setOpen] = useState(false);
			const [active, setActive] = useState(-1);
			const [pos, setPos] = useState(null);
			const buttonRef = useRef(null);
			const menuRef = useRef(null);
			const selected = options.find(option => option.value === value);
			const close = () => setOpen(false);
			const place = () => {
				const rect = buttonRef.current?.getBoundingClientRect();
				if (!rect) return null;
				const height = Math.min(options.length * 34 + 8, 268);
				const below = window.innerHeight - rect.bottom;
				const flip = below < height + 12 && rect.top > height + 12;
				const width = Math.max(rect.width, minWidth);
				return {
					left: Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8)),
					top: flip ? Math.max(8, rect.top - height - 4) : rect.bottom + 4,
					width,
				};
			};
			const openMenu = () => {
				if (disabled === true) return;
				const next = place();
				if (next === null) return;
				setPos(next);
				setActive(Math.max(0, options.findIndex(option => option.value === value)));
				setOpen(true);
			};
			useEffect(() => {
				if (!open) return undefined;
				const onDown = event => {
					if (menuRef.current?.contains(event.target) || buttonRef.current?.contains(event.target)) return;
					close();
				};
				const onScroll = () => close();
				document.addEventListener("mousedown", onDown, true);
				window.addEventListener("scroll", onScroll, true);
				window.addEventListener("resize", onScroll);
				return () => {
					document.removeEventListener("mousedown", onDown, true);
					window.removeEventListener("scroll", onScroll, true);
					window.removeEventListener("resize", onScroll);
				};
			}, [open]);
			const pick = option => {
				if (!option || option.disabled === true) return;
				onChange(option.value);
				close();
				buttonRef.current?.focus?.({ preventScroll: true });
			};
			const onKeyDown = event => {
				if (!open) {
					if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
						event.preventDefault();
						openMenu();
					}
					return;
				}
				if (event.key === "Escape") {
					event.preventDefault();
					close();
					return;
				}
				if (event.key === "ArrowDown" || event.key === "ArrowUp") {
					event.preventDefault();
					const delta = event.key === "ArrowDown" ? 1 : -1;
					let next = active;
					for (let step = 0; step < options.length; step += 1) {
						next = (next + delta + options.length) % options.length;
						if (options[next].disabled !== true) break;
					}
					setActive(next);
					return;
				}
				if (event.key === "Enter") {
					event.preventDefault();
					pick(options[active]);
				}
			};
			return h(react.Fragment, null,
				h("button", {
					ref: buttonRef,
					type: "button",
					className: "bk-picker" + (className ? ` ${className}` : ""),
					disabled: disabled === true,
					onClick: () => { if (open) close(); else openMenu(); },
					onKeyDown,
					"aria-label": ariaLabel,
					"aria-haspopup": "listbox",
					"aria-expanded": open,
				},
					h("span", { className: "bk-picker-v" }, renderValue ? renderValue(selected) : (selected?.label ?? "")),
					h("span", { className: "bk-picker-c", "aria-hidden": "true" }),
				),
				open && pos
					? reactDom.createPortal(
						h("div", {
							ref: menuRef,
							className: "bk-pickermenu",
							role: "listbox",
							"aria-label": ariaLabel,
							style: { left: `${pos.left}px`, top: `${pos.top}px`, width: `${pos.width}px` },
						},
							options.map((option, index) => h("button", {
								key: option.value === "" ? "__empty" : option.value,
								type: "button",
								role: "option",
								"aria-selected": option.value === value,
								disabled: option.disabled === true,
								className: "bk-pickerrow" + (option.value === value ? " on" : "") + (index === active ? " active" : ""),
								onMouseEnter: () => setActive(index),
								onClick: () => pick(option),
							},
								option.dot ? h("span", { className: "bk-pdot " + option.dot, "aria-hidden": "true" }) : null,
								h("span", { className: "bk-picker-label" }, option.label),
								option.value === value ? h("span", { className: "bk-picker-check", "aria-hidden": "true" }, "✓") : null,
							)),
						),
						document.body,
					)
					: null,
			);
		}


// 详情：所有字段常驻，空值给占位，靠纵向滚动控制高度，绝不靠隐藏字段来收高度。
// 卡片 90% 的用法是回看，先给完整信息；要改才点「编辑」。
function CardReader(props) {
	const { sessionId, card, anchors, overlay, onEdit, onClose, onChanged, closeAll, hideBack } = props;
	const [busy, setBusy] = useState(false);
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [srcOpen, setSrcOpen] = useState(true);
	useEffect(() => { props.registerCloseGuard?.(null); }, []);
	const sid = card.sessionId ?? sessionId;
	const title = plainTitle(card.title, 200) || card.title || "(无标题)";
	const note = String(card.note || "").trim();
	const tags = Array.isArray(card.tags) ? card.tags : [];
	const snapshot = String(card.snapshot?.text ?? "");
	const list = Array.isArray(anchors) ? anchors : [];
	const parent = card.parentId ? list.find(item => item.anchorId === card.parentId) : null;
	const kids = descendantsOf(list, card.anchorId);
	const usages = (Array.isArray(card.usages) ? card.usages : []).slice()
		.sort((left, right) => String(right.lastAt ?? "").localeCompare(String(left.lastAt ?? "")));
	const usageTotal = usages.reduce((sum, row) => sum + (Number(row.count) || 0), 0);
	const rangeLabel = card.range === "question" ? "提问" : card.range === "both" ? "提问和回复" : "回复";
	const kindLabel = card.bindKind === "user" ? "提问" : "回复";
	const turnKnown = Number(card.turn) > 0;
	const sessionLabel = card.sessionTitle || sessionTitleOfId(sid) || shortSession(sid);
	const chars = card.snapshot?.chars ?? 0;
	const token = tokenFor(card);

	const patchStatus = async () => {
		if (busy) return;
		setBusy(true);
		try {
			await post("update", { sessionId: sid, anchorId: card.anchorId, patch: { status: card.status === "done" ? "open" : "done" } });
			await refreshCard(sid);
		} catch (failure) {
			toast(friendlyError(failure));
		} finally {
			setBusy(false);
		}
	};
	const quote = () => {
		if (quoteToComposer(card.anchorId, token)) { toast("已把引用放进输入框"); return; }
		navigator.clipboard.writeText(token).then(
			() => toast("输入框不在这里，已复制记号"),
			() => toast("复制失败，请手动输入引用记号", "error"),
		);
	};
	const copyToken = async () => {
		try {
			await navigator.clipboard.writeText(token);
			toast("已复制引用记号");
		} catch {
			toast("复制失败，请手动选中复制", "error");
		}
	};
	const locate = async () => {
		if (await revealCardTurn(card, sessionId)) return;
		toast("原对话不在当前窗口，原文已保存在卡片里", "error");
	};
	const jumpUsage = async row => {
		if (closeAll) closeAll();
		else if (overlay) onClose?.();
		const focused = await focusSession(row.sessionId);
		if (!focused) { toast("那个会话不在当前窗口", "error"); return; }
		const turn = Number(row.lastTurn) || 0;
		if (turn > 0) await revealTurn(turn, false);
		else toast("已切到那个会话，引用位置可能已被清理", "error");
	};
	const remove = async () => {
		if (busy) return;
		setBusy(true);
		try {
			await post("delete", { sessionId: sid, anchorId: card.anchorId });
			await refreshCard(sid);
			setConfirmDelete(false);
			toast("已删除，可在回收站恢复");
			onChanged?.();
			onClose?.();
		} catch (failure) {
			toast(friendlyError(failure));
		} finally {
			setBusy(false);
		}
	};

	const field = (label, value, empty) => h("div", { className: "bk-rfield" + (empty ? " empty" : "") },
		h("span", { className: "bk-rlabel" }, label),
		h("span", { className: "bk-rvalue" }, value),
	);

	return h("div", { className: "bk-reader" },
		h("div", { className: "bk-reader-bar" },
			overlay || hideBack ? null : h("button", { type: "button", className: "bk-backbar", onClick: onClose }, icoBack, "返回列表"),
			h("span", { className: "bk-spacer" }),
			h("button", {
				type: "button",
				className: "bk-donebtn" + (card.status === "done" ? " on" : ""),
				disabled: busy,
				onClick: patchStatus,
			}, card.status === "done" ? "已完成" : "标完成"),
			h("button", { type: "button", className: "bk-btn primary", onClick: onEdit }, "编辑"),
		),
		h("div", { className: "bk-reader-body" },
			h("h2", { className: "bk-reader-title" }, title),
			h("div", { className: "bk-reader-meta" },
				h("span", null, h("span", { className: "bk-pdot " + (card.status || "open"), "aria-hidden": "true" }), STATUS_LABEL[card.status] || "未完成"),
				h("span", null, relativeTime(card.createdAt)),
				h("span", null, chars + " 字"),
				h("span", { className: "bk-reader-use" }, usageTotal > 0 ? "引用 " + usageTotal + " 次" : "未被引用"),
			),

			h("section", { className: "bk-rsec" },
				h("div", { className: "bk-rsec-head" }, "属性"),
				h("div", { className: "bk-rgrid" },
					h("div", { className: "bk-rfield" },
						h("span", { className: "bk-rlabel" }, "状态"),
						h("span", { className: "bk-rvalue" }, h("span", { className: "bk-pdot " + (card.status || "open") }), STATUS_LABEL[card.status] || "未完成"),
					),
					field("标记范围", rangeLabel),
					field("上级", parent ? (plainTitle(parent.title, 40) || "(无标题)") : "无上级", !parent),
					field("下级", kids.length > 0 ? kids.length + " 张" : "没有下级卡片", kids.length === 0),
					field("对话位置", turnKnown ? "第 " + card.turn + " 轮 · " + kindLabel : "未知轮次", !turnKnown),
					field("来源类型", kindLabel),
				),
			),

			h("section", { className: "bk-rsec" },
				h("div", { className: "bk-rsec-head" }, "备注"),
				note ? h("p", { className: "bk-rnote" }, note) : h("p", { className: "bk-rempty" }, "未填写备注。点右上角「编辑」可以补一句这张卡为什么值得留下。"),
			),

			h("section", { className: "bk-rsec" },
				h("div", { className: "bk-rsec-head" }, "标签"),
				tags.length > 0
					? h("div", { className: "bk-rtags" }, tags.map(tag => h("span", { key: tag, className: "bk-tagchip static" }, tag)))
					: h("p", { className: "bk-rempty" }, "还没有标签。编辑里可以加，用来做搜索和分组。"),
			),

			h("section", { className: "bk-rsec" },
				h("div", { className: "bk-rsec-head" }, "原文快照",
					h("span", { className: "bk-rsec-dim" }, chars + " 字" + (card.snapshot?.truncated ? " · 已截断" : "")),
					h("button", { type: "button", className: "bk-link", onClick: () => setSrcOpen(value => !value) }, srcOpen ? "收起" : "展开"),
				),
				srcOpen
					? (snapshot
						? h("pre", { className: "bk-rsrc" }, readableSnapshot(snapshot))
						: h("p", { className: "bk-rempty" }, "这条消息没有可保存的原文。"))
					: null,
			),

			h("section", { className: "bk-rsec" },
				h("div", { className: "bk-rsec-head" }, "来源"),
				h("div", { className: "bk-rgrid" },
					field("所属会话", sessionLabel),
					field("创建时间", absoluteTime(card.createdAt)),
					field("更新时间", absoluteTime(card.updatedAt)),
					field("原文长度", chars + " 字" + (card.snapshot?.truncated ? "（已截断）" : "")),
				),
				h("div", { className: "bk-rrow" },
					h("span", { className: "bk-rlabel" }, "引用记号"),
					h("code", { className: "bk-rtoken" }, token),
					h("button", { type: "button", className: "bk-link", onClick: copyToken }, "复制"),
				),
				h("div", { className: "bk-srcactions" },
					h("button", { type: "button", className: "bk-link", onClick: locate }, iconLocate, "回到原对话"),
				),
			),

			h("section", { className: "bk-rsec" },
				h("div", { className: "bk-rsec-head" }, "引用",
					h("span", { className: "bk-rsec-dim" }, usageTotal > 0 ? "共 " + usageTotal + " 次" : "暂无"),
				),
				usages.length > 0
					? h("div", { className: "bk-usages" }, usages.map(row => {
						const name = row.sessionTitle || sessionTitleOfId(row.sessionId) || shortSession(row.sessionId);
						return h("button", {
							key: row.sessionId,
							type: "button",
							className: "bk-usage",
							title: "跳到「" + name + "」里最近一次引用",
							onClick: () => jumpUsage(row),
						},
							h("span", { className: "bk-uname" }, name),
							h("span", { className: "bk-ucount" }, (Number(row.count) || 0) + " 次" + (Number(row.lastTurn) > 0 ? " · 第 " + row.lastTurn + " 轮" : row.lastAt ? " · " + relativeTime(row.lastAt) : "")),
						);
					}))
					: h("p", { className: "bk-rempty" }, "还没有在对话里引用过这张卡。发送带这张卡的消息后，这里会按会话记一次。"),
				h("div", { className: "bk-hint" }, "同一条消息重发不会重复计数。"),
			),

			h("section", { className: "bk-rsec" },
				h("div", { className: "bk-rsec-head" }, "下级卡片",
					h("span", { className: "bk-rsec-dim" }, kids.length > 0 ? kids.length + " 张" : "暂无"),
				),
				kids.length > 0
					? h("div", { className: "bk-rkids" }, kids.map(child => h("div", { key: child.anchorId, className: "bk-rkid" },
						h("span", { className: "bk-pdot " + (child.status || "open"), "aria-hidden": "true" }),
						h("span", { className: "bk-rkid-t" }, plainTitle(child.title, 60) || "(无标题)"),
					)))
					: h("p", { className: "bk-rempty" }, "没有下级卡片。在编辑里把「上级」指向这张卡，别的卡就会挂在它下面。"),
			),
		),

		h("div", { className: "bk-reader-foot" },
			confirmDelete
				? [
					h("span", { key: "q", className: "bk-reader-delq" }, "删除后进回收站，保留期内可恢复"),
					h("span", { key: "sp", className: "bk-spacer" }),
					h("button", { key: "c", type: "button", className: "bk-link", onClick: () => setConfirmDelete(false) }, "取消"),
					h("button", { key: "d", type: "button", className: "bk-btn danger-solid", disabled: busy, onClick: remove }, busy ? "删除中…" : "确认删除"),
				]
				: [
					h("button", { key: "del", type: "button", className: "bk-link danger", onClick: () => setConfirmDelete(true) }, "删除"),
					h("span", { key: "sp", className: "bk-spacer" }),
					h("button", { key: "q2", type: "button", className: "bk-link", onClick: quote }, "插到输入框"),
					h("button", { key: "l", type: "button", className: "bk-link", onClick: locate }, "回到原对话"),
					h("span", { key: "t", className: "bk-reader-dim" }, absoluteTime(card.updatedAt)),
				],
		),
	);
}

// 读/写切换的外壳：默认阅读，点「编辑」才挂 CardDetail；保存或取消回到阅读。
function CardShell(props) {
	const mode = props.mode || "edit";
	const [editing, setEditing] = useState(mode === "create");
	if (editing) {
		return h(CardDetail, Object.assign({}, props, {
			onClose: () => {
				if (mode === "create") props.onClose?.();
				else setEditing(false);
			},
		}));
	}
	const usages = Array.isArray(props.card?.usages) ? props.card.usages : [];
	const usageTotal = usages.reduce((sum, row) => sum + (Number(row.count) || 0), 0);
	return h(CardReader, Object.assign({}, props, {
		usageTotal,
		onEdit: () => setEditing(true),
	}));
}

function CardDetail(props) {
			const { sessionId, card, anchors, overlay, onClose, onChanged, registerCloseGuard, closeAll, mode = "edit", onCreated, onBusyChange, hideBack } = props;
			const [title, setTitle] = useState(card.title);
			const [note, setNote] = useState(card.note || "");
			const [tagList, setTagList] = useState([...(card.tags || [])]);
			const [tagInput, setTagInput] = useState("");
			const createAutoParent = mode === "create" && readPref(AUTO_PARENT_KEY, "true") !== "false";
			const [parentId, setParentId] = useState(createAutoParent ? "__auto" : (card.parentId || ""));
			const [status, setStatus] = useState(card.status || "open");
			const [range, setRange] = useState(card.range || "reply");
			const [busy, setBusy] = useState(false);
			const [error, setError] = useState("");
			const [confirmDelete, setConfirmDelete] = useState(false);
			const [confirmClose, setConfirmClose] = useState(false);
			const [cascade, setCascade] = useState(false);
			const [copied, setCopied] = useState(false);
			const titleRef = useRef(null);
			const detailRef = useRef(null);

			// 从列表进详情时把焦点交给详情容器（不是某个按钮，避免一进来就亮一个焦点框）；
			// 否则原来的行被卸载，焦点会掉到 body，Tab 也从页面开头重来。
			useEffect(() => {
				if (!overlay) detailRef.current?.focus?.({ preventScroll: true });
			}, [card.anchorId, overlay]);

			// 重新拉一次列表，引用次数和会话标题才是最新的
			useEffect(() => {
				if (mode === "create") return;
				refreshCard(card.sessionId ?? sessionId).catch(() => {});
			}, [card.anchorId, mode]);

			useEffect(() => {
				// 列表里显示的是清洗过的标题，详情输入框也一致；保存时会把清洗后的标题写回
				setTitle(plainTitle(card.title, 200) || card.title);
				setNote(card.note || "");
				setTagList([...(card.tags || [])]);
				setTagInput("");
				setParentId(createAutoParent ? "__auto" : (card.parentId || ""));
				setStatus(card.status || "open");
				setRange(card.range || "reply");
				setError("");
				setConfirmDelete(false);
				setConfirmClose(false);
			}, [card.anchorId, mode]);
			useEffect(() => {
				const element = titleRef.current;
				if (!element) return;
				element.style.height = "auto";
				element.style.height = `${element.scrollHeight}px`;
			}, [title]);

			const save = async () => {
				const tagsToSave = tagInput.trim() === "" ? tagList : mergeTags(tagList, tagInput);
				setBusy(true);
				onBusyChange?.(true);
				setError("");
				try {
					if (mode === "create") {
						const payload = await post("create", {
							sessionId,
							messageId: card.messageId,
							title,
							note,
							tags: tagsToSave,
							parentId: parentId === "__auto" ? undefined : (parentId || null),
							autoParent: parentId === "__auto",
							status,
							range,
						});
						await refreshCard(sessionId);
						toast("已创建标卡");
						onCreated?.(payload.anchor);
						onClose?.();
						return true;
					}
					await post("update", {
						sessionId,
						anchorId: card.anchorId,
						patch: {
							title,
							note,
							tags: tagsToSave,
							parentId: parentId || null,
							status,
							range,
						},
					});
					await refreshCard(sessionId);
					setTagList(tagsToSave);
					setTagInput("");
					setConfirmClose(false);
					toast("已保存");
					onChanged?.();
					onClose?.();
					return true;
				} catch (failure) {
					// 表单很长，错误条可能在视口外；再弹一条 toast，保证一定看得见
					const text = friendlyError(failure);
					setError(text);
					toast(text, "error");
					return false;
				} finally {
					setBusy(false);
					onBusyChange?.(false);
				}
			};

			const remove = async () => {
				setBusy(true);
				setError("");
				try {
					await post("delete", { sessionId, anchorId: card.anchorId, cascade });
					await refreshCard(sessionId);
					setConfirmDelete(false);
					onChanged?.();
					// 容器内的详情不关：让 CoverDetail 换成「已删除，可恢复」，避免删完就被弹回列表
					if (overlay) onClose?.();
				} catch (failure) {
					const text = friendlyError(failure);
					setError(text);
					toast(text, "error");
				} finally {
					setBusy(false);
				}
			};

			const referenceToken = () => {
				if (mode === "create") return messageRefTokenFor(card.messageId, title);
				const localTitle = plainTitle(title, 24) || plainTitle(card.title, 24) || "";
				return localTitle ? `[[${localTitle}｜${card.anchorId}]]` : `[[${card.anchorId}]]`;
			};

			const copyToken = async () => {
				try {
					await navigator.clipboard.writeText(referenceToken());
					setCopied(true);
					setTimeout(() => setCopied(false), 1200);
				} catch {
					setError("复制失败，请手动输入引用记号");
				}
			};

			// 插入引用不关闭弹窗：新建态可以先引用再决定建不建卡
			const quote = () => {
				const token = referenceToken();
				const inserted = mode === "create"
					? insertMessageRefToComposer(card.messageId, title)
					: quoteToComposer(card.anchorId, token);
				if (inserted) {
					toast("已插入引用");
					return;
				}
				navigator.clipboard.writeText(token).then(
					() => toast("输入框不在这里，已复制引用", "error"),
					() => toast("插入失败，请手动输入引用记号", "error"),
				);
			};

			const descendants = descendantsOf(anchors, card.anchorId);
			const blocked = new Set([card.anchorId, ...descendants.map(other => other.anchorId)]);
			const options = anchors
				.filter(other => !blocked.has(other.anchorId))
				.map(other => ({ value: other.anchorId, label: other.title }));
			const parentChoices = mode === "create"
				? [{ value: "__auto", label: "自动（跟随问题里的引用）" }, { value: "", label: "无上级" }, ...options]
				: [{ value: "", label: "无上级" }, ...options];
			const childCount = descendants.length;
			const usages = (Array.isArray(card.usages) ? card.usages : [])
				.slice()
				.sort((left, right) => String(right.lastAt ?? "").localeCompare(String(left.lastAt ?? "")));
			const usageTotal = usages.reduce((sum, row) => sum + (Number(row.count) || 0), 0);
			const usageHint = backfillState?.at
				? `历史引用已补扫（${absoluteTime(backfillState.at)}）；新引用在发送时记录。`
				: "历史引用正在后台补扫；新引用在发送时记录。";
			const hasQuestion = Boolean(card.sources?.question?.text) || (card.bindKind === "user" && Boolean(card.snapshot?.text));
			const hasReply = Boolean(card.sources?.reply?.text) || (card.bindKind !== "user" && Boolean(card.snapshot?.text));
			const srcItem = (label, value, title) => h("div", { className: "bk-srcitem" },
				h("span", { className: "bk-sk" }, label),
				h("span", { className: "bk-sv", title: title ?? value }, value || "—"),
			);
			const locateOriginal = async () => {
				setError("");
				if (closeAll) closeAll();
				else if (overlay) onClose?.();
				const found = await revealCardTurn(card);
				if (!found) toast("原对话不在当前窗口，原文已保存在卡片里", "error");
			};
			const jumpUsage = async row => {
				setError("");
				if (closeAll) closeAll();
				else if (overlay) onClose?.();
				const focused = await focusSession(row.sessionId);
				if (!focused) {
					toast("那个会话不在当前窗口", "error");
					return;
				}
				let turn = Number(row.lastTurn) || 0;
				if (row.lastMessageId) {
					try {
						const payload = await post("locate", { sessionId: row.sessionId, messageId: row.lastMessageId });
						turn = Number(payload.turn) || turn;
					} catch {
						/* 消息可能已被清理，退回记录里的轮次 */
					}
				}
				if (turn > 0) await revealTurn(turn, false);
				else toast("已切到那个会话，引用位置可能已被清理", "error");
			};
			const initialTags = (card.tags || []).join("\u0000");
			// 输入框里是清洗后的标题；和它比，不然一打开就被当成「有未保存修改」
			const initialTitle = plainTitle(card.title, 200) || card.title;
			const initialParent = createAutoParent ? "__auto" : (card.parentId || "");
			const dirty = title !== initialTitle || note !== (card.note || "") || tagList.join("\u0000") !== initialTags || parentId !== initialParent || tagInput.trim() !== "" || status !== (card.status || "open") || range !== (card.range || "reply");
			const commit = () => {
				if (mode === "create") { save(); return; }
				if (!dirty) { onClose?.(); return; }
				save();
			};
			const addTag = raw => {
				if (String(raw).trim() === "") return;
				setTagList(list => mergeTags(list, raw));
				setTagInput("");
			};
			const removeTag = tag => setTagList(list => list.filter(value => value !== tag));
			const onTagKey = event => {
				if (event.key === "Enter" || event.key === "," || event.key === "，" || event.key === "、") {
					event.preventDefault();
					addTag(tagInput);
				} else if (event.key === "Backspace" && tagInput === "" && tagList.length > 0) {
					event.preventDefault();
					removeTag(tagList[tagList.length - 1]);
				}
			};
			const requestClose = () => {
				if (mode === "create") { onClose?.(); return; }
				if (dirty) setConfirmClose(true);
				else onClose?.();
			};
			useEffect(() => {
				if (registerCloseGuard) registerCloseGuard(requestClose);
				return () => { if (registerCloseGuard) registerCloseGuard(null); };
			}, [registerCloseGuard, dirty, onClose]);

			return h("div", {
				className: "bk-detail",
				ref: detailRef,
				tabIndex: -1,
				onKeyDown: event => {
					if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
						event.preventDefault();
						commit();
						return;
					}
					// 面板里的详情没有浮层，Esc 也要能回列表
					if (!overlay && event.key === "Escape") {
						event.preventDefault();
						event.stopPropagation();
						requestClose();
					}
				},
			},
				overlay || hideBack ? null : h("button", { type: "button", className: "bk-back", onClick: requestClose }, icoBack, "返回列表"),

				h("section", { className: "bk-dsection" },
					h("div", { className: "bk-dsection-head" }, "卡片内容"),
					h("div", { className: "bk-field" },
						h("label", { className: "bk-label" }, "标题"),
						h("textarea", {
							className: "bk-titleinput",
							rows: 1,
							ref: titleRef,
							value: title,
							onChange: event => setTitle(event.target.value),
							placeholder: "给这张卡起个标题",
							maxLength: 200,
							"aria-label": "卡片标题",
						}),
					),
					h("div", { className: "bk-field" },
						h("label", { className: "bk-label" }, "备注"),
						h("textarea", { className: "bk-note", value: note, onChange: event => setNote(event.target.value), placeholder: "这张卡为什么值得留下？", "aria-label": "备注" }),
					),
					h("div", { className: "bk-field" },
						h("label", { className: "bk-label" }, "标签"),
						h("div", { className: "bk-tagbox" },
							tagList.map(tag => h("span", { key: tag, className: "bk-tagchip" },
								tag,
								h("button", { type: "button", onClick: () => removeTag(tag), "aria-label": "移除标签" }, "×"),
							)),
							h("input", {
								className: "bk-taginput",
								value: tagInput,
								onChange: event => setTagInput(event.target.value),
								onKeyDown: onTagKey,
								onBlur: () => addTag(tagInput),
								placeholder: tagList.length ? "加标签…" : "输入标签，回车或逗号生成",
								"aria-label": "添加标签",
							}),
						),
					),
					h("details", { className: "bk-src", open: true },
						h("summary", null, "原文快照（标记时保存）"),
						h("pre", null, readableSnapshot(card.snapshot?.text ?? "")),
					),
				),

				h("section", { className: "bk-dsection" },
					h("div", { className: "bk-dsection-head" }, "属性"),
					h("div", { className: "bk-attr-grid" },
						h("div", { className: "bk-field" },
							h("label", { className: "bk-label" }, "状态"),
							h(SelectMenu, {
								value: status,
								options: [
									{ value: "open", label: "未完成", dot: "open" },
									{ value: "done", label: "已完成", dot: "done" },
									{ value: "arch", label: "已归档", dot: "arch" },
								],
								onChange: setStatus,
								ariaLabel: "状态",
								disabled: busy,
								minWidth: 200,
								renderValue: option => h(react.Fragment, null,
									h("span", { className: "bk-pdot " + (option?.dot || "open"), "aria-hidden": "true" }),
									option?.label || "未完成",
								),
							}),
						),
						h("div", { className: "bk-field" },
							h("label", { className: "bk-label" }, "上级"),
							h(SelectMenu, {
								value: parentId,
								options: parentChoices,
								onChange: setParentId,
								ariaLabel: "上级卡片",
								disabled: busy,
								minWidth: 220,
							}),
						),
						h("div", { className: "bk-field" },
							h("label", { className: "bk-label" }, "标记范围"),
							h(SelectMenu, {
								value: range,
								options: [
									{ value: "question", label: "提问", disabled: !hasQuestion },
									{ value: "reply", label: "回复", disabled: !hasReply },
									{ value: "both", label: "提问和回复", disabled: !hasQuestion || !hasReply },
								],
								onChange: setRange,
								ariaLabel: "标记范围",
								disabled: busy,
								minWidth: 180,
							}),
						),
					),
				),

				h("section", { className: "bk-dsection" },
					h("div", { className: "bk-dsection-head" }, "来源"),
					h("div", { className: "bk-srcgrid" },
						srcItem("所属会话", card.sessionTitle || sessionTitleOfId(card.sessionId ?? sessionId) || shortSession(card.sessionId ?? sessionId)),
						srcItem("对话位置", Number(card.turn) > 0 ? `第 ${card.turn} 轮 · ${card.bindKind === "user" ? "提问" : "回复"}` : "未知轮次"),
						srcItem("创建时间", mode === "create" ? "保存后生成" : absoluteTime(card.createdAt)),
						srcItem("更新时间", mode === "create" ? "保存后生成" : absoluteTime(card.updatedAt)),
						srcItem("原文长度", `${card.snapshot?.chars ?? 0} 字${card.snapshot?.truncated ? "（已截断）" : ""}`),
					),
					h("div", { className: "bk-srcactions" },
						h("button", { type: "button", className: "bk-link", onClick: locateOriginal }, iconLocate, "回到原对话"),
					),
				),
				mode === "create" ? null : h("section", { className: "bk-dsection" },
					h("div", { className: "bk-dsection-head" }, usageTotal > 0 ? `引用 · 共 ${usageTotal} 次` : "引用"),
					usages.length === 0
						? h("div", { className: "bk-emptyline" }, "还没有在对话里引用过这张卡。")
						: h("div", { className: "bk-usages" }, usages.map(row => {
							const title = row.sessionTitle || sessionTitleOfId(row.sessionId) || shortSession(row.sessionId);
							return h("button", {
								key: row.sessionId,
								type: "button",
								className: "bk-usage",
								title: `跳到「${title}」里最近一次引用`,
								onClick: () => jumpUsage(row),
							},
								h("span", { className: "bk-uname" }, title),
								h("span", { className: "bk-ucount" }, `${Number(row.count) || 0} 次${Number(row.lastTurn) > 0 ? ` · 第 ${row.lastTurn} 轮` : row.lastAt ? ` · ${relativeTime(row.lastAt)}` : ""}`),
							);
						})),
					h("div", { className: "bk-hint" }, usageHint, "同一条消息重发不会重复计数。"),
				),

				error ? h("div", { className: "bk-warn", role: "alert" }, error) : null,
				confirmClose
					? h("div", { className: "bk-confirm" },
						h("div", { className: "bk-confirm-title" }, "有未保存的修改"),
						h("div", { className: "bk-confirm-body" }, "关闭后，标题、备注、标签、上级、状态、来源的改动会丢失。"),
						h("div", { className: "bk-actions" },
							h("button", { className: "bk-btn", onClick: () => setConfirmClose(false) }, "继续编辑"),
							h("button", { className: "bk-btn danger", onClick: onClose }, "放弃并关闭"),
						),
					)
					: null,
				mode !== "create" && confirmDelete
					? h("div", { className: "bk-confirm", role: "group", "aria-label": "删除确认" },
						h("div", { className: "bk-confirm-title" }, `删除「${plainTitle(card.title) || "这张卡"}」`),
						h("div", { className: "bk-confirm-body" },
							`${retentionKeepText()}：对话中的引用还会显示卡名${retentionTail()}。`,
							childCount > 0
								? [
									h("label", { key: "keep" }, h("input", { type: "radio", checked: !cascade, onChange: () => setCascade(false) }), ` 只删除这张卡（保留 ${childCount} 张子卡片）`),
									h("label", { key: "all" }, h("input", { type: "radio", checked: cascade, onChange: () => setCascade(true) }), ` 同时删除这张卡和 ${childCount} 张子卡片`),
								]
								: null,
						),
						h("div", { className: "bk-actions" },
							h("button", { type: "button", className: "bk-btn", onClick: () => setConfirmDelete(false) }, "取消"),
							h("button", { type: "button", className: "bk-btn danger-solid", disabled: busy, onClick: remove }, busy ? "删除中…" : "删除"),
						),
					)
					: h("div", { className: "bk-footer" },
						mode === "create"
							? null
							: h("button", { type: "button", className: "bk-link danger", onClick: () => setConfirmDelete(true) }, "删除卡片"),
						h("span", { className: "bk-spacer" }),
						h("button", { type: "button", className: "bk-link", onClick: copyToken }, copied ? "已复制" : "复制引用"),
						h("button", { type: "button", className: "bk-btn", disabled: busy, title: "把引用插入输入框", onClick: quote }, "插入引用"),
						h("button", { type: "button", className: "bk-btn", disabled: busy, onClick: requestClose }, "取消"),
						h("button", { type: "button", className: "bk-btn primary", disabled: busy, onClick: commit }, mode === "create"
							? (busy ? "创建中…" : "新建标卡")
							: (busy ? "保存中…" : "保存")),
					),
			);
		}

		/* ------------------------------------------------------------- row */

		// 搜索命中高亮：只切文本，不改大小写
		function highlightParts(text, keyword) {
			const raw = String(text ?? "");
			const needle = String(keyword || "").trim();
			if (!needle) return [raw];
			const lower = raw.toLowerCase();
			const hit = needle.toLowerCase();
			const out = [];
			let from = 0;
			let n = 0;
			for (;;) {
				const at = lower.indexOf(hit, from);
				if (at < 0) { if (from < raw.length) out.push(raw.slice(from)); break; }
				if (at > from) out.push(raw.slice(from, at));
				out.push(h("mark", { key: "hl" + n, className: "bk-hl" }, raw.slice(at, at + hit.length)));
				n += 1;
				from = at + hit.length;
			}
			return out.length ? out : [raw];
		}

		// 列表行：标题两行 + 元信息（时间/轮次/字数/标签/所属会话）+ 悬停快捷操作。
		function CardRow(props) {
			const { card, depth, sessionLabel, onSessionClick, currentSessionId, kidCount, onOpen, onChanged, siblingIds = [], onReorder, keyword, selected, onSelect } = props;
			const usageRows = Array.isArray(card.usages) ? card.usages : [];
			const usageCount = usageRows.reduce((sum, row) => sum + (Number(row.count) || 0), 0);
			const usageTip = usageRows
				.map(row => `${row.sessionTitle || shortSession(row.sessionId)}：${Number(row.count) || 0} 次`)
				.join("；");
			const [askDelete, setAskDelete] = useState(false);
			const [busy, setBusy] = useState(false);
			const [dropEdge, setDropEdge] = useState(null);

			const quote = () => {
				if (quoteToComposer(card.anchorId, tokenFor(card))) {
					toast("已把引用放进输入框");
					return;
				}
				navigator.clipboard.writeText(tokenFor(card)).then(
					() => toast("输入框不在这里，已复制记号"),
					() => toast("复制失败，请手动输入引用记号", "error"),
				);
			};

			const locate = async () => {
				if (await revealCardTurn(card, currentSessionId)) return;
				toast("原对话不在当前窗口，原文已保存在卡片里", "error");
			};

			const toggleDone = async () => {
				if (busy) return;
				setBusy(true);
				try {
					await post("update", {
						sessionId: card.sessionId,
						anchorId: card.anchorId,
						patch: { status: card.status === "done" ? "open" : "done" },
					});
					await refreshCard(card.sessionId);
					onChanged?.();
				} catch (failure) {
					toast(friendlyError(failure), "error");
				} finally {
					setBusy(false);
				}
			};

			// 删除改成确认弹窗：后果写清楚，不再用「同一按钮点两下」
			const remove = () => {
				if (busy) return;
				setBusy(true);
				post("delete", { sessionId: card.sessionId, anchorId: card.anchorId, cascade: false })
					.then(async () => {
						setAskDelete(false);
						toast("已删除");
						await refreshCard(card.sessionId);
						onChanged?.();
					})
					.catch(failure => toast(friendlyError(failure), "error"))
					.finally(() => setBusy(false));
			};

			const tags = (card.tags ?? []).slice(0, 2);
			const shownTitle = plainTitle(card.title) || "（无标题）";
			const openRow = () => onOpen(card);

			const onDragStart = event => {
				const payload = JSON.stringify({
					id: card.anchorId,
					parentId: card.parentId ?? null,
					sessionId: card.sessionId ?? currentSessionId ?? "",
				});
				event.dataTransfer.effectAllowed = "move";
				event.dataTransfer.setData("application/x-biaoka-reorder", payload);
				const row = event.currentTarget.closest(".bk-row");
				if (row) event.dataTransfer.setDragImage(row, 24, 20);
			};
			const onDragOver = event => {
				if (!event.dataTransfer.types.includes("application/x-biaoka-reorder")) return;
				event.preventDefault();
				event.dataTransfer.dropEffect = "move";
				const rect = event.currentTarget.getBoundingClientRect();
				setDropEdge(event.clientY < rect.top + rect.height / 2 ? "before" : "after");
			};
			const onDrop = event => {
				event.preventDefault();
				const raw = event.dataTransfer.getData("application/x-biaoka-reorder");
				const edge = dropEdge;
				setDropEdge(null);
				if (!raw || !edge) return;
				let data;
				try { data = JSON.parse(raw); } catch { return; }
				if (!data || data.id === card.anchorId) return;
				if ((data.parentId ?? null) !== (card.parentId ?? null)) return;
				if ((data.sessionId ?? "") !== (card.sessionId ?? "")) return;
				const ids = siblingIds.filter(id => id !== data.id);
				let index = ids.indexOf(card.anchorId);
				if (index < 0) return;
				if (edge === "after") index += 1;
				ids.splice(index, 0, data.id);
				onReorder?.(ids);
			};

			return h("div", {
				className: `bk-row ${card.status} ${selected ? "sel" : ""} ${depth > 0 ? "bk-rowkid" : ""}${dropEdge ? ` drop-${dropEdge}` : ""}`,
				tabIndex: -1,
				onKeyDown: event => {
					if (event.key === "Enter") {
						event.preventDefault();
						openRow();
					}
				},
				onDragOver,
				onDragLeave: () => setDropEdge(null),
				onDrop,
				// 整行可点：点标题、备注、空白都能进详情；点按钮/拖拽把手/勾选区域由各自处理
				onClick: event => {
					if (event.defaultPrevented) return;
					if (event.target.closest?.("button, a, input, textarea, select, .bk-grip")) return;
					if (event.metaKey || event.ctrlKey || event.shiftKey) {
						event.preventDefault();
						onSelect?.(card.anchorId, { shift: event.shiftKey });
						return;
					}
					openRow();
				},
			},
				h("span", {
					className: "bk-grip",
					draggable: true,
					title: "拖动调整卡片顺序",
					"aria-hidden": "true",
					onDragStart,
					onDragEnd: () => setDropEdge(null),
				}),
				h("div", { className: "bk-rowmain" },
					h("button", {
						type: "button",
						className: "bk-rowopen",
						title: shownTitle,
						"data-anchor-id": card.anchorId,
						"aria-label": `打开卡片：${shownTitle}（${STATUS_LABEL[card.status]}）`,
						onClick: event => {
							if (event.metaKey || event.ctrlKey || event.shiftKey) {
								event.preventDefault();
								onSelect?.(card.anchorId, { shift: event.shiftKey });
								return;
							}
							openRow();
						},
					},
						h("span", { className: "bk-rowtitle" }, ...highlightParts(shownTitle, keyword)),
					),
					card.note ? h("div", { className: "bk-rownote", title: card.note }, String(card.note).replace(/\s+/g, " ").trim()) : null,
					h("div", { className: "bk-rowmeta", onClick: openRow },
						h("button", {
							type: "button",
							className: "bk-statustext " + card.status,
							title: card.status === "done" ? "已完成，点击重新打开" : card.status === "arch" ? "已归档，点击标记完成" : "未完成，点击标记完成",
							"aria-label": STATUS_LABEL[card.status] + "，点击切换完成状态",
							disabled: busy,
							onClick: event => { event.stopPropagation(); toggleDone(); },
						}, STATUS_LABEL[card.status]),
						h("span", { className: "bk-sep", "aria-hidden": "true" }, "·"),
						h("span", null, relativeTime(card.createdAt)),
						usageCount > 0
							? [
								h("span", { key: "usesep", className: "bk-sep", "aria-hidden": "true" }, "·"),
								h("span", { key: "use", className: "bk-use", title: usageTip }, `引用 ${usageCount}`),
							]
							: null,
						kidCount > 0 ? [h("span", { key: "kidsep", className: "bk-sep", "aria-hidden": "true" }, "·"), h("span", { key: "kid", title: `${kidCount} 张下级卡片` }, `↳ ${kidCount}`)] : null,
						...tags.slice(0, 2).map(tag => h("span", { key: tag, className: "bk-tag" }, tag)),
						tags.length > 2 ? h("span", { key: "__moretag", className: "bk-tag bk-tagmore", title: tags.slice(2).join(" / ") }, "+" + (tags.length - 2)) : null,
						sessionLabel
							? h(onSessionClick ? "button" : "span", {
								key: "session",
								type: onSessionClick ? "button" : undefined,
								className: "bk-sess",
								title: onSessionClick ? `只看「${sessionLabel}」的卡片` : sessionLabel,
								onClick: onSessionClick
									? event => { event.stopPropagation(); onSessionClick(); }
									: undefined,
							}, sessionLabel)
							: null,
					),
				),
				h("div", { className: "bk-rowact" },
					h("button", {
						type: "button",
						"data-act": "quote",
						className: "bk-act", title: "引用到输入框", "aria-label": "引用到输入框",
						onClick: event => { event.stopPropagation(); quote(); },
					}, "引用"),
					h("button", {
						type: "button",
						"data-act": "locate",
						className: "bk-act", title: "回到原对话", "aria-label": "回到原对话",
						onClick: event => { event.stopPropagation(); locate(); },
					}, "定位"),
					h("button", {
						type: "button",
						"data-act": "done",
						className: "bk-act", title: card.status === "done" ? "重新打开" : "标记完成",
						"aria-label": card.status === "done" ? "重新打开" : "标记完成",
						disabled: busy,
						onClick: event => { event.stopPropagation(); toggleDone(); },
					}, card.status === "done" ? "重开" : "完成"),
					h("button", {
						type: "button",
						"data-act": "delete",
						className: "bk-act danger",
						title: kidCount > 0 ? `删除这张卡（${kidCount} 张下级升到顶层）` : "删除这张卡",
						"aria-label": "删除",
						disabled: busy,
						onClick: event => { event.stopPropagation(); setAskDelete(true); },
					}, "删除"),
				),
				askDelete ? h(DeleteDialog, {
					title: shownTitle,
					kidCount,
					busy,
					onCancel: () => { if (!busy) setAskDelete(false); },
					onConfirm: remove,
				}) : null,
			);
		}

		/* -------------------------------------------------------------- panel */

		const FILTERS = [
			["all", "全部状态"],
			["open", "未完成"],
			["done", "已完成"],
			["arch", "已归档"],
		];

		function LoadingSkeleton() {
			return h("div", { className: "bk-skel" },
				h("span", { className: "bk-sr" }, "加载中…"),
				[0, 1, 2].map(index => h("div", { key: index, className: "bk-skelrow", "aria-hidden": "true" },
					h("span", { className: "bk-skeldot" }),
					h("div", { className: "bk-skelmain" },
						h("div", { className: "bk-skelbar" }),
						h("div", { className: "bk-skelbar w2 h2" }),
					),
				)),
			);
		}

		function EmptyState(props) {
			return h("div", { className: "bk-empty" },
				props.icon ? h("span", { className: "bk-empty-ico" }, props.icon) : null,
				h("b", null, props.title),
				props.hint ? h("span", null, props.hint) : null,
				props.children ?? null,
			);
		}

		// 列表里的删除：单独的确认框，把「不可恢复 / 下级升到顶层」写明
		function DeleteDialog(props) {
			const modalRef = useRef(null);
			useFocusTrap(modalRef, props.onCancel);
			useScrollLock();
			return reactDom.createPortal(
				h("div", {
					className: "bk-overlay",
					onMouseDown: event => { if (event.target === event.currentTarget && !props.busy) props.onCancel(); },
				},
					h("div", {
						className: "bk-modal bk-modal-sm",
						ref: modalRef,
						role: "alertdialog",
						"aria-modal": "true",
						"aria-labelledby": "bk-delete-title",
						tabIndex: -1,
					},
						h("div", { className: "bk-mhead" },
							h("b", { id: "bk-delete-title" }, "删除这张卡？"),
							h("button", { type: "button", className: "bk-close", onClick: props.onCancel, title: "取消", "aria-label": "取消" }, closeIcon),
						),
						h("div", { className: "bk-del-body" },
							h("div", { className: "bk-del-name", title: props.title }, props.title),
							h("p", null, props.kidCount > 0
							? `${retentionKeepText()}${retentionTail()}。它的 ${props.kidCount} 张下级会升到顶层，不会被删除。`
							: `${retentionKeepText()}${retentionTail()}。`
							),
						),
						h("div", { className: "bk-modal-foot" },
							h("button", { type: "button", className: "bk-btn", disabled: props.busy, onClick: props.onCancel }, "取消"),
							h("button", { type: "button", className: "bk-btn danger-solid", disabled: props.busy, onClick: props.onConfirm }, props.busy ? "删除中…" : "删除"),
						),
					),
				),
				document.body,
			);
		}

		// 同一个列表同时供右栏面板和左侧「标卡」整页使用：
		// 面板默认只看当前会话，整页默认看全部会话。
		function Panel(props) {
			const page = props.mode === "page";
			const view = props.mode === "view";
			const flat = page || view;
			const customFloat = props.customFloat === true;
			const sessionId = props.sessionId;
			useComposer(props);
			const tabInfo = page ? undefined : (typeof props.useTabInfo === "function" ? props.useTabInfo() : undefined);
			const floating = tabInfo?.panel?.isFloating === true;
			const paneId = tabInfo?.panel?.id;
			const store = useStore(sessionId);
			const [openCard, setOpenCard] = useState(null);
			const lastAnchorRef = useRef(null);
			const [scope, setScope] = useState(page || !sessionId ? "all" : "session");
			const [maxed, setMaxed] = useState(() => isFloatMaxed());
			const [filter, setFilter] = useState("all");
			const [query, setQuery] = useState("");
			const [visibleCount, setVisibleCount] = useState(200);
			const [error, setError] = useState("");
			const [selected, setSelected] = useState(() => new Set());
			const lastSelRef = useRef(null);
			// scope: "session" 当前会话 | "all" 全部会话 | "s:<id>" 只看某个会话
			const cross = scope !== "session";
			const pinnedSession = scope.startsWith("s:") ? scope.slice(2) : "";
			// 总览一直加载：跨会话列表要用，当前会话模式下用它取会话标题；
			// 整页/视图模式没有 sessionId，store.loaded 永远不会变 true，必须直接放行
			const overviewState = useOverview(flat || store.loaded);

			useEffect(() => {
				setQuery("");
				setScope(page || !sessionId ? "all" : "session");
				setFilter("all");
				setVisibleCount(200);
				setSelected(new Set());
				}, [sessionId, page, view]);

			// 换筛选/搜索/会话范围时回到第一批，避免停在“加载更多”的深处
			useEffect(() => { setVisibleCount(200); }, [scope, filter, query]);

			const refresh = () => {
				setError("");
				const job = cross ? loadOverview() : load(sessionId);
				return job.catch(failure => setError(friendlyError(failure)));
			};

			// 浮窗把刷新按钮搬到窗口标题栏，面板这一行就不再画，省下 30px 给列表
			useEffect(() => {
				if (!customFloat) return undefined;
				const onRefresh = () => { refresh(); };
				window.addEventListener("biaoka:panel-refresh", onRefresh);
				return () => window.removeEventListener("biaoka:panel-refresh", onRefresh);
			}, [customFloat, sessionId, cross]);

			// 面板模式：页签上已经写了「标卡」，头部不再重复大标题，只留会话/范围一行
			// 四个容器共用一个头部：标题 + 张数 + 动作，一行 46px
			const head = (titleText) => h("div", { className: "bk-head" },
				h("div", { className: "bk-headmain" },
					h("div", { className: "bk-headtitle" },
						h("b", null, titleText),
						h("span", { className: "bk-count" }, (typeof source === "undefined" ? 0 : source.length) + " 张"),
					),
				),
			
			h("div", { className: "bk-headacts" },
					h("button", { type: "button", className: "bk-icon", title: "刷新", "aria-label": "刷新", onClick: refresh }, icoRefresh),
					page
						? null
						: floating
							? h("button", {
								type: "button",
								className: "bk-icon",
								title: maxed ? "还原窗口" : "最大化",
								"aria-label": maxed ? "还原窗口" : "最大化窗口",
								onClick: () => { setFloatMaxed(!maxed); setMaxed(!maxed); },
							}, maxed ? icoRestore : icoMax)
							: null,
					page || customFloat
						? null
						: floating
							? h("button", { type: "button", className: "bk-icon", title: "收回右栏", "aria-label": "收回右栏", onClick: () => dockPanel(paneId) }, icoDock)
							: h("button", {
								type: "button",
								className: "bk-icon",
								title: "在独立窗口打开",
								"aria-label": "在独立窗口打开",
								onClick: () => { if (!openFloatWindow(sessionId)) toast("没能打开标卡窗口", "error"); },
							}, makeFloatIcon()),
					h(SettingsButton),
				),
			);

			if (!sessionId && !flat) {
				return h("div", { className: "bk-empty" }, "没有正在查看的会话");
			}

			const source = cross
				? overviewState.anchors.filter(card => pinnedSession === "" || card.sessionId === pinnedSession)
				: store.anchors;
			const loaded = cross ? overviewState.loaded : store.loaded;
			const loadError = cross ? overviewState.error : store.error;

			// 详情统一走 CoverDetail 抽屉（见下方 openCard）；
			// 这里曾经有一份「把列表替换成内联详情」的分支，早已没人能触发，已移除。

			const sessionTitleOf = card => card.sessionTitle
				?? overviewState.sessions.find(row => row.sessionId === card.sessionId)?.title
				?? shortSession(card.sessionId ?? sessionId);

			// 先按搜索词收窄，再算计数：数字跟着搜索结果走，不是全库死数
			const keyword = query.trim().toLowerCase();
			const searched = keyword === "" ? source : source.filter(card => [
				card.title,
				card.note ?? "",
				(card.tags ?? []).join(" "),
				card.snapshot?.text ?? "",
				cross ? sessionTitleOf(card) : "",
			].join(" ").toLowerCase().includes(keyword));

			const counts = {
				all: searched.length,
				open: searched.filter(card => card.status === "open").length,
				done: searched.filter(card => card.status === "done").length,
				arch: searched.filter(card => card.status === "arch").length,
			};

			const cards = filter === "all" ? searched : searched.filter(card => card.status === filter);
			// 全部会话里只有真的混着多个会话时才贴来源，单会话时每行重复一枚胶囊只是噪音
			const multiSession = new Set(cards.map(card => card.sessionId)).size > 1;

			// 直接下级数量，行里显示 ↳ N
			const kidCounts = new Map();
			for (const card of cards) {
				if (!card.parentId) continue;
				kidCounts.set(card.parentId, (kidCounts.get(card.parentId) ?? 0) + 1);
			}

			// 手动排序：同一会话、同一上级为同一组；拖行时只在这一组内移动
			const anchorPool = cross ? overviewState.anchors : store.anchors;
			const groupKey = card => `${card.sessionId ?? sessionId}\u0000${card.parentId ?? ""}`;
			const siblingGroups = new Map();
			for (const card of anchorPool) {
				const key = groupKey(card);
				if (!siblingGroups.has(key)) siblingGroups.set(key, []);
				siblingGroups.get(key).push(card);
			}
			for (const group of siblingGroups.values()) group.sort(byManual);
			const reorderGroup = async (card, ids) => {
				try {
					await post("reorder", { sessionId: card.sessionId ?? sessionId, parentId: card.parentId ?? null, ids });
					if (cross) await loadOverview();
					else await load(sessionId);
				} catch (failure) {
					toast(friendlyError(failure), "error");
				}
			};

			const ordered = orderedCards(cards);
			// 多选：点行时按住 ⌘/Ctrl 切换，Shift 连选；批量栏只做三种最常用操作
			const sessionOfCard = card => card.sessionId ?? sessionId;
			const toggleSelect = (anchorId, opts) => {
				setSelected(prev => {
					const next = new Set(prev);
					if (opts?.shift && lastSelRef.current) {
						const ids = shown.map(row => row.card.anchorId);
						const a = ids.indexOf(lastSelRef.current);
						const b = ids.indexOf(anchorId);
						if (a >= 0 && b >= 0) {
							for (let k = Math.min(a, b); k <= Math.max(a, b); k += 1) next.add(ids[k]);
							lastSelRef.current = anchorId;
							return next;
						}
					}
					if (next.has(anchorId)) next.delete(anchorId);
					else next.add(anchorId);
					lastSelRef.current = anchorId;
					return next;
				});
			};
			const bulkSetStatus = async status => {
				const ids = [...selected];
				if (ids.length === 0) return;
				for (const id of ids) {
					const card = source.find(item => item.anchorId === id);
					if (!card) continue;
					try { await post("update", { sessionId: sessionOfCard(card), anchorId: id, patch: { status } }); } catch { /* 单张失败不阻断 */ }
				}
				await (cross ? loadOverview() : load(sessionId));
				setSelected(new Set());
				toast("已更新 " + ids.length + " 张");
			};
			const bulkDelete = async () => {
				const ids = [...selected];
				if (ids.length === 0) return;
				for (const id of ids) {
					const card = source.find(item => item.anchorId === id);
					if (!card) continue;
					try { await post("delete", { sessionId: sessionOfCard(card), anchorId: id, cascade: false }); } catch { /* ignore */ }
				}
				await (cross ? loadOverview() : load(sessionId));
				setSelected(new Set());
				toast("已删除 " + ids.length + " 张");
			};
			const shown = ordered.slice(0, visibleCount);
			const hasMore = ordered.length > shown.length;
			const rows = shown.map(({ card, depth }) => h(CardRow, {
				key: card.anchorId,
				card,
				depth,
				sessionLabel: cross && multiSession ? sessionTitleOf(card) : "",
				siblingIds: (siblingGroups.get(groupKey(card)) ?? []).map(item => item.anchorId),
				onReorder: ids => reorderGroup(card, ids),
				onSessionClick: cross ? () => setScope(`s:${card.sessionId ?? ""}`) : undefined,
				currentSessionId: sessionId,
				kidCount: kidCounts.get(card.anchorId) ?? 0,
				keyword: query,
				selected: selected.has(card.anchorId),
				onSelect: toggleSelect,
				onOpen: target => {
					// 列表点进去统一是详情弹窗，不再把列表替换成内联详情
					lastAnchorRef.current = target.anchorId;
					setOpenCard({ anchorId: target.anchorId, sessionId: target.sessionId ?? sessionId });
				},
				onChanged: () => { load(sessionId).catch(() => {}); },
			}));

			const empty = !loaded
				? (loadError
					? h(EmptyState, {
						icon: floating ? null : icoAlert,
						title: "读取失败",
						hint: friendlyError(loadError),
					}, h("button", { type: "button", className: "bk-btn", onClick: refresh }, "重试"))
					: h(LoadingSkeleton))
				: source.length === 0
					? h(EmptyState, {
						icon: floating ? null : icoBookmarkBig,
						title: "还没有标卡",
						hint: cross
							? "打开任意会话，在回复末尾点一下书签，卡片就会出现在这里。"
							: "在任意一轮回复末尾点一下书签，把它标成第一张卡片。",
					})
					: cards.length === 0
						? (keyword !== ""
							? h(EmptyState, {
								icon: floating ? null : icoSearch,
								title: `没有找到「${query.trim()}」`,
								hint: "试试更短的关键词，或清空搜索。",
							}, h("button", {
								type: "button",
								className: "bk-btn",
								onClick: () => setQuery(""),
							}, "清空搜索"))
							: h(EmptyState, {
								icon: floating ? null : icoSearch,
								title: `没有「${FILTERS.find(([value]) => value === filter)?.[1] ?? "这个状态"}」的卡片`,
								hint: "切换到「全部状态」看看其它卡片。",
							}, h("button", {
								type: "button",
								className: "bk-btn",
								onClick: () => setFilter("all"),
							}, "看全部状态")))
						: null;

			const scopeLabel = pinnedSession
				? (overviewState.sessions.find(row => row.sessionId === pinnedSession)?.title ?? shortSession(pinnedSession))
				: "";
			const sessionTitle = overviewState.sessions.find(row => row.sessionId === sessionId)?.title ?? "";
			// 会话筛选：页面/右栏/浮窗共用。目标会话有卡的都列出来，带张数。
			const here = sessionId ?? currentSessionId();
			const countsBySession = new Map();
			for (const card of overviewState.anchors) {
				const sid = card.sessionId;
				if (sid) countsBySession.set(sid, (countsBySession.get(sid) || 0) + 1);
			}
			const titlesBySession = new Map(overviewState.sessions.map(row => [row.sessionId, row.title]));
			const sessionChoices = [...countsBySession.entries()]
				.map(([id, count]) => ({ id, count, title: titlesBySession.get(id) || shortSession(id) }))
				.filter(choice => !(sessionId && choice.id === sessionId))
				.sort((a, b) => b.count - a.count || String(a.title).localeCompare(String(b.title), "zh"));
			if (here && !sessionId && !sessionChoices.some(choice => choice.id === here)) {
				const localCount = store.anchors.length || countsBySession.get(here) || 0;
				if (localCount > 0) sessionChoices.unshift({ id: here, count: localCount, title: titlesBySession.get(here) || sessionTitle || shortSession(here) });
			}
			const sessionValue = scope === "all" ? "all" : scope === "session" ? "session" : `s:${pinnedSession}`;
			return h("div", { className: flat ? "bk-panel bk-page" : "bk-panel" },
				h("span", {
					className: "bk-sr",
					role: "status",
					"aria-live": "polite",
				}, loaded ? `显示 ${cards.length} 张，共 ${source.length} 张` : "加载中"),
				customFloat ? null : head("标卡"),
				error ? h("div", { className: "bk-warn", role: "alert", style: { padding: "6px 14px" } }, error) : null,
				h("div", { className: "bk-bar" },
					h("div", { className: "bk-sessionwrap" },
						h(SelectMenu, {
							value: sessionValue,
							options: [
								{ value: "all", label: overviewState.loaded ? `全部会话 · ${overviewState.anchors.length}` : "全部会话" },
								sessionId ? { value: "session", label: store.loaded ? `本会话 · ${store.anchors.length}` : "本会话" } : null,
								...sessionChoices.map(choice => ({ value: `s:${choice.id}`, label: `${choice.title} · ${choice.count}` })),
							].filter(Boolean),
							onChange: value => setScope(value),
							ariaLabel: "按会话筛选",
							minWidth: 240,
							className: "bk-sessionpick",
						}),
					),
					h("div", { className: "bk-filtsel" },
						h(SelectMenu, {
							value: filter,
							options: FILTERS.map(([value, label]) => ({ value, label: counts[value] > 0 ? `${label} · ${counts[value]}` : label })),
							renderValue: option => String(option?.label || "").split(" · ")[0],
							onChange: value => setFilter(value),
							ariaLabel: "按状态筛选",
							minWidth: 84,
							className: "bk-statuspick",
						}),
					),
					loaded ? h("div", { className: "bk-filters" },
						FILTERS.map(([value, label]) => h("button", {
							key: value,
							type: "button",
							className: filter === value ? "bk-chipf on" : "bk-chipf",
							"aria-pressed": filter === value,
							onClick: () => setFilter(value),
						}, label, (counts[value] > 0 || filter === value)
							? h("span", { className: "bk-n" }, String(counts[value]))
							: null)),
					) : null,
					h("div", { className: "bk-search" },
						h("span", { className: "bk-ico" }, icoSearch),
						h("input", {
							value: query,
							onChange: event => setQuery(event.target.value),
							placeholder: "搜标题、备注、标签",
							"aria-label": "搜索标卡",
						}),
						query ? h("button", {
							type: "button",
							className: "bk-clear",
							title: "清空搜索",
							"aria-label": "清空搜索",
							onClick: () => setQuery(""),
						}, closeIcon) : null,
					),
				),
				selected.size > 0 ? h("div", { className: "bk-bulk", role: "region", "aria-label": "批量操作" },
					h("b", null, String(selected.size)), " 张已选",
					h("span", { className: "bk-spacer" }),
					h("button", { type: "button", onClick: () => bulkSetStatus("done") }, "标完成"),
					h("button", { type: "button", onClick: () => bulkSetStatus("open") }, "标未完成"),
					h("button", { type: "button", className: "danger", onClick: bulkDelete }, "删除"),
					h("button", { type: "button", onClick: () => setSelected(new Set()) }, "取消"),
				) : null,
				h("div", {
					className: "bk-list",
				tabIndex: 0,
					onKeyDown: event => {
						if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
						const items = [...event.currentTarget.querySelectorAll("[data-anchor-id]")];
						if (items.length === 0) return;
						const index = items.indexOf(document.activeElement);
						const next = index < 0
							? items[0]
							: items[Math.max(0, Math.min(items.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))];
						next?.focus?.();
						event.preventDefault();
					},
				},
				empty,
					rows,
					hasMore ? h("div", { className: "bk-more" },
						h("button", { type: "button", className: "bk-btn", onClick: () => setVisibleCount(value => value + 200) }, `加载更多（还有 ${ordered.length - shown.length} 张）`),
					) : null,
				),
				loaded ? h("div", { className: "bk-foot" },
					h("button", {
						type: "button",
						title: "导出整个会话，不受搜索和状态筛选影响",
						onClick: async () => {
							setError("");
							try {
								const result = await exportSession(pinnedSession || sessionId, cross && !pinnedSession);
								if (result === "copied") toast("已复制 Markdown 到剪贴板");
								else if (result === "saved") toast("已导出 Markdown");
							} catch (failure) {
								setError(friendlyError(failure));
							}
						},
					}, icoDownload, pinnedSession ? "导出该会话" : cross ? "导出全部会话" : "导出本会话"),
					(keyword !== "" || filter !== "all" || cards.length !== source.length || hasMore)
						? h("span", { className: "bk-right" }, `显示 ${shown.length} / 共 ${source.length} 张`)
						: null,
				) : null,
				openCard ? h(CoverDetail, {
					sessionId: openCard.sessionId,
					anchorId: openCard.anchorId,
					pool: source,
					// 关闭后把焦点还回原来那一行，键盘用户不会掉到 body 上
					onClose: () => {
						const anchorId = lastAnchorRef.current;
						setOpenCard(null);
						requestAnimationFrame(() => {
							if (anchorId) document.querySelector(`[data-anchor-id="${anchorId}"]`)?.focus?.({ preventScroll: true });
						});
					},
				}) : null,
			);
		}

		/* ------------------------------------------------------------ overlay */

		function FloatWindowHost() {
			const [state, setState] = useState(floatWin.get());
			const sectionRef = useRef(null);
			useEffect(() => floatWin.subscribe(next => setState(next)), []);
			if (!state.open) return null;
			const style = { left: `${state.x}px`, top: `${state.y}px`, width: `${state.width}px`, height: `${state.height}px` };

			// 拖/缩放期间只改 section 的 inline style，不 setState；
			// 否则每个 pointermove 都会重渲染整个面板（列表、搜索框），看起来闪和卡。
			const startDrag = event => {
				if (event.button !== 0 || state.maxed) return;
				if (event.target.closest?.("button")) return;
				const section = sectionRef.current;
				if (!section) return;
				event.preventDefault();
				const startX = event.clientX;
				const startY = event.clientY;
				const baseX = state.x;
				const baseY = state.y;
				let lastX = baseX;
				let lastY = baseY;
				const onMove = moveEvent => {
					const vw = window.innerWidth || 1280;
					const vh = window.innerHeight || 800;
					lastX = Math.max(8, Math.min(vw - state.width - 8, baseX + moveEvent.clientX - startX));
					lastY = Math.max(8, Math.min(vh - state.height - 8, baseY + moveEvent.clientY - startY));
					section.style.left = `${Math.round(lastX)}px`;
					section.style.top = `${Math.round(lastY)}px`;
				};
				const onUp = () => {
					window.removeEventListener("pointermove", onMove);
					window.removeEventListener("pointerup", onUp);
					window.removeEventListener("pointercancel", onUp);
					document.body.style.userSelect = "";
					if (Math.round(lastX) !== baseX || Math.round(lastY) !== baseY) {
						floatWin.set({ x: Math.round(lastX), y: Math.round(lastY) });
					}
				};
				document.body.style.userSelect = "none";
				window.addEventListener("pointermove", onMove);
				window.addEventListener("pointerup", onUp);
				window.addEventListener("pointercancel", onUp);
			};

			const startResize = event => {
				if (event.button !== 0 || state.maxed) return;
				const section = sectionRef.current;
				if (!section) return;
				event.preventDefault();
				const startX = event.clientX;
				const startY = event.clientY;
				const baseW = state.width;
				const baseH = state.height;
				let lastW = baseW;
				let lastH = baseH;
				const onMove = moveEvent => {
					const vw = window.innerWidth || 1280;
					const vh = window.innerHeight || 800;
					lastW = Math.max(360, Math.min(vw - state.x - 8, baseW + moveEvent.clientX - startX));
					lastH = Math.max(320, Math.min(vh - state.y - 8, baseH + moveEvent.clientY - startY));
					section.style.width = `${Math.round(lastW)}px`;
					section.style.height = `${Math.round(lastH)}px`;
				};
				const onUp = () => {
					window.removeEventListener("pointermove", onMove);
					window.removeEventListener("pointerup", onUp);
					window.removeEventListener("pointercancel", onUp);
					document.body.style.userSelect = "";
					if (Math.round(lastW) !== baseW || Math.round(lastH) !== baseH) {
						floatWin.set({ width: Math.round(lastW), height: Math.round(lastH) });
					}
				};
				document.body.style.userSelect = "none";
				window.addEventListener("pointermove", onMove);
				window.addEventListener("pointerup", onUp);
				window.addEventListener("pointercancel", onUp);
			};

			const toggleMax = event => {
				if (event?.target?.closest?.("button")) return;
				if (state.maxed && state.prev) {
					floatWin.set({ maxed: false, ...state.prev, prev: null });
				} else {
					const rect = floatWorkspaceRect();
					floatWin.set({
						maxed: true,
						prev: { x: state.x, y: state.y, width: state.width, height: state.height },
						x: rect.x,
						y: rect.y,
						width: rect.width,
						height: rect.height,
					});
				}
			};

			const onKeyDown = event => {
				if (event.key === "Escape" && !document.querySelector(".bk-overlay")) {
					event.stopPropagation();
					closeFloatWindow();
				}
			};

			return reactDom.createPortal(
				h("section", {
					className: "bk-floatwin",
					style,
					ref: sectionRef,
					role: "dialog",
					"aria-label": "标卡独立窗口",
					onKeyDown,
				},
					h("div", { className: "bk-floatwin-bar", onPointerDown: startDrag, onDoubleClick: toggleMax },
						h("span", { className: "bk-floatwin-grip", "aria-hidden": "true" }),
						h("span", { className: "bk-floatwin-title" }, "标卡"),
						h("div", { className: "bk-floatwin-acts" },
							h("button", {
								type: "button",
								className: "bk-icon",
								title: "刷新",
								"aria-label": "刷新",
								onClick: () => window.dispatchEvent(new CustomEvent("biaoka:panel-refresh")),
							}, icoRefresh),
							h("button", {
								type: "button",
								className: "bk-icon",
								title: state.maxed ? "还原窗口" : "最大化窗口",
								"aria-label": state.maxed ? "还原窗口" : "最大化窗口",
								onClick: () => toggleMax(),
							}, state.maxed ? icoRestore : icoMax),
							h("button", {
								type: "button",
								className: "bk-icon",
								title: "关闭",
								"aria-label": "关闭标卡窗口",
								onClick: closeFloatWindow,
							}, closeIcon),
						),
					),
					h("div", { className: "bk-floatwin-body" },
						h(Panel, {
							key: state.sessionId,
							sessionId: state.sessionId,
							mode: "float",
							customFloat: true,
							useTabInfo: undefined,
						}),
					),
					h("div", { className: "bk-floatwin-resize", "aria-hidden": "true", onPointerDown: startResize }),
				),
				document.body,
			);
		}

		// 容器内详情：盖住自己所在的 panel，不 portal 到 body，绝不超出容器。
		// 宽容器（整页）由 CSS 收成右侧 480 的双栏，窄容器整幅覆盖。
		function CoverDetail(props) {
			const { sessionId, anchorId, pool, onClose } = props;
			const store = useStore(sessionId);
			const card = store.anchors.find(item => item.anchorId === anchorId)
				?? (pool || []).find(item => item.anchorId === anchorId);
			// 刚在这个详情里删掉时，store 会把它挪进 deleted；这里直接给一条恢复路径，不用跑去设置里找
			const removed = card ? undefined : (store.deleted || []).find(item => item.anchorId === anchorId);
			const guardRef = useRef(null);
			const rootRef = useRef(null);
			const [restoring, setRestoring] = useState(false);
			const requestClose = () => {
				const guard = guardRef.current;
				if (guard) guard();
				else onClose?.();
			};
			const restoreCard = async () => {
				if (!removed || restoring) return;
				setRestoring(true);
				try {
					await post("restore", { sessionId: removed.sessionId ?? sessionId, anchorId });
					await refreshCard(removed.sessionId ?? sessionId);
					toast("已恢复这张卡");
				} catch (failure) {
					toast(friendlyError(failure), "error");
				} finally {
					setRestoring(false);
				}
			};
			useEffect(() => {
				rootRef.current?.focus?.({ preventScroll: true });
			}, [anchorId]);
			// Esc 关闭：焦点可能落在列表行或按钮上，所以挂在 document 冒泡阶段
			useEffect(() => {
				const onKey = event => {
					if (event.key !== "Escape" || event.defaultPrevented) return;
					const active = document.activeElement;
					// 输入框里的 Esc 先交给 CardDetail 自己处理（比如收起候选）
					if (active && active !== rootRef.current && rootRef.current?.contains(active)
						&& active.matches?.("input, textarea, select")) return;
					event.preventDefault();
					requestClose();
				};
				document.addEventListener("keydown", onKey);
				return () => document.removeEventListener("keydown", onKey);
			}, [anchorId]);
			return h("div", {
				className: "bk-cover",
				ref: rootRef,
				tabIndex: -1,
				role: "dialog",
				"aria-label": "标卡详情",
				onKeyDown: event => {
					if (event.key === "Escape") {
						event.preventDefault();
						event.stopPropagation();
						requestClose();
					}
				},
			},
				h("div", { className: "bk-cover-bar" },
					h("button", { type: "button", className: "bk-backbar", onClick: requestClose }, icoBack, "返回列表"),
					h("span", { className: "bk-cover-t" }, plainTitle(card?.title ?? removed?.title) || "详情"),
					h("button", { type: "button", className: "bk-close", onClick: requestClose, title: "关闭 (Esc)", "aria-label": "关闭详情" }, closeIcon),
				),
				h("div", { className: "bk-cover-body" },
					card
						? h(CardShell, {
							sessionId: card.sessionId ?? sessionId,
							card,
							anchors: store.anchors,
							hideBack: true,
							closeAll: onClose,
							onClose,
							registerCloseGuard: guard => { guardRef.current = guard; },
							onChanged: () => refreshCard(card.sessionId ?? sessionId),
						})
						: h(EmptyState, {
							icon: icoAlert,
							title: removed ? "这张卡刚被删除" : "这张卡已被删除",
							hint: removed ? "还在回收站里，保留期内都能恢复。" : "它可能是在另一个窗口里被删掉的。",
						},
							removed ? h("button", { type: "button", className: "bk-btn", disabled: restoring, onClick: restoreCard }, restoring ? "恢复中" : "恢复这张卡") : null,
							h("button", { type: "button", className: "bk-btn", onClick: onClose }, "返回列表"),
						),
				),
			);
		}

		function Overlay(props) {
			const { sessionId, anchorId, onClose, closeAll } = props;
			const store = useStore(sessionId);
			const card = store.anchors.find(item => item.anchorId === anchorId);
			const guardRef = useRef(null);
			const modalRef = useRef(null);
			const requestClose = () => {
				const guard = guardRef.current;
				if (guard) guard();
				else onClose();
			};
			useFocusTrap(modalRef, requestClose);
			useScrollLock();
			return reactDom.createPortal(
				h("div", {
					className: "bk-overlay bk-as-drawer",
					onMouseDown: event => { if (event.target === event.currentTarget) requestClose(); },
				},
					h("div", {
						className: "bk-modal bk-modal-detail bk-drawer",
						ref: modalRef,
						role: "dialog",
						"aria-modal": "true",
						"aria-labelledby": "bk-card-title",
						tabIndex: -1,
					},
						h("div", { className: "bk-mhead" },
							h("b", { id: "bk-card-title" }, "标卡详情"),
							h("button", { type: "button", className: "bk-close", onClick: requestClose, title: "关闭 (Esc)", "aria-label": "关闭" }, closeIcon),
						),
						card
							? h(CardShell, {
								sessionId,
								card,
								anchors: store.anchors,
								overlay: true,
								onClose,
								closeAll,
								registerCloseGuard: guard => { guardRef.current = guard; },
								onChanged: () => refreshCard(sessionId),
							})
							: store.error
								? h(EmptyState, { icon: icoAlert, title: "读取失败", hint: store.error })
								: store.loaded
									? h(EmptyState, { icon: icoAlert, title: "这张卡已被删除", hint: "它可能是在另一个窗口里被删掉的。" })
									: h(LoadingSkeleton),
					),
				),
				document.body,
			);
		}

		/* 全局卡片详情宿主：输入框里的 chip 点击后由它打开详情，
		   不依赖条子/面板/入口开关是否挂着，也能按卡片自己的会话取数据。 */
		function GlobalCardOverlay() {
			const [detail, setDetail] = useState(null);
			useEffect(() => {
				const onOpen = event => {
					const next = event.detail;
					if (!next?.anchorId) return;
					setDetail({ anchorId: next.anchorId, sessionId: next.sessionId });
				};
				window.addEventListener("biaoka:open-card", onOpen);
				return () => window.removeEventListener("biaoka:open-card", onOpen);
			}, []);
			if (!detail) return null;
			return h(Overlay, {
				sessionId: detail.sessionId,
				anchorId: detail.anchorId,
				onClose: () => setDetail(null),
			});
		}

		/* --------------------------------------------------------------- chip */

		// 每一轮引用过哪些卡片（由气泡里的记号胶囊登记），轮次尾部的小胶囊读它
		const turnRefs = new Map();
		const turnRefListeners = new Map(); // turn -> Set(listener)

		function turnListeners(turn) {
			let set = turnRefListeners.get(turn);
			if (!set) { set = new Set(); turnRefListeners.set(turn, set); }
			return set;
		}

		function noteTurnRef(turn, anchorId, delta) {
			if (!Number.isSafeInteger(turn) || !anchorId) return;
			let refs = turnRefs.get(turn);
			if (!refs) { refs = new Map(); turnRefs.set(turn, refs); }
			const next = (refs.get(anchorId) ?? 0) + delta;
			if (next > 0) refs.set(anchorId, next);
			else refs.delete(anchorId);
			if (refs.size === 0) turnRefs.delete(turn);
			for (const listener of turnListeners(turn)) {
				try { listener(); } catch { /* listener already gone */ }
			}
		}

		function AnchorChip(props) {
			const { node, sessionId } = props;
			const store = useStore(sessionId);
			const [open, setOpen] = useState(false);
			const chipRef = useRef(null);
			const anchorId = node?.data?.anchorId;
			const isMessage = node?.data?.kind === "message" || String(anchorId || "").startsWith("m_");
			const tokenTitle = node?.data?.title || "";
			useEffect(() => {
				if (isMessage) return undefined;
				const row = chipRef.current?.closest("[data-chat-turn]");
				const turn = Number(row?.getAttribute("data-chat-turn"));
				if (!Number.isSafeInteger(turn)) return undefined;
				noteTurnRef(turn, anchorId, 1);
				return () => noteTurnRef(turn, anchorId, -1);
			}, [anchorId, isMessage]);
			const localCard = isMessage ? undefined : store.anchors.find(item => item.anchorId === anchorId);
			const localDeleted = isMessage ? undefined : (store.deleted || []).find(item => item.anchorId === anchorId);
			// 记号可能是别的会话里的卡：本会话找不到时去总览里再找一次
			const overviewState = useOverview(store.loaded && !isMessage && localCard === undefined && localDeleted === undefined);
			const card = localCard ?? (isMessage ? undefined : overviewState.anchors.find(item => item.anchorId === anchorId));
			const removedCard = localDeleted ?? (isMessage ? undefined : (overviewState.deleted || []).find(item => item.anchorId === anchorId));
			const deleted = !card && Boolean(removedCard);
			const archived = card?.status === "arch";
			const missing = !isMessage && store.loaded && localCard === undefined && !deleted && overviewState.loaded && card === undefined;
			if (isMessage) {
				const label = plainTitle(tokenTitle) || "引用原消息";
				const locate = () => {
					const messageId = String(anchorId).replace(/^m_/, "");
					post("locate", { sessionId, messageId })
						.then(payload => { revealTurn(payload.turn, true); })
						.catch(() => toast("原消息不在当前窗口，引用只保存在文字里", "error"));
				};
				return h("button", {
					type: "button",
					ref: chipRef,
					className: "bk-chip quote",
					title: label,
					"aria-label": `回到引用消息：${label}`,
					onClick: locate,
				},
					h("span", { className: "bk-chip-t" }, label),
				);
			}
			const untilAt = deleted && removedCard
				? (removedCard.deletedUntil ? Date.parse(removedCard.deletedUntil) : (retentionDays && removedCard.deletedAt ? Date.parse(removedCard.deletedAt) + retentionDays * 86400000 : NaN))
				: NaN;
			const until = Number.isFinite(untilAt) ? new Date(untilAt) : null;
			const untilText = until && Number.isFinite(until.getTime())
				? `${until.getFullYear()}-${String(until.getMonth() + 1).padStart(2, "0")}-${String(until.getDate()).padStart(2, "0")}`
				: "";
			const chipLabel = card
				? (plainTitle(card.title) || "无标题卡片")
				: deleted
					? (plainTitle(removedCard.title) || "已删除的卡")
					: (missing ? "已删除的卡" : "引用卡片");
			return h(react.Fragment, null,
				h("button", {
					type: "button",
					ref: chipRef,
					className: `bk-chip${archived ? " arch" : ""}${missing ? " gone" : ""}${deleted ? " deleted" : ""}`,
					title: deleted
						? `${chipLabel}（已删除${untilText ? `，保留至 ${untilText}` : ""}）`
						: card
							? `${chipLabel}${archived ? "（已归档）" : ""}${card.sessionId && card.sessionId !== sessionId ? "（来自其它会话）" : ""}`
							: missing ? "这张卡已被删除" : anchorId,
								"aria-label": `打开标卡：${label}`,
					disabled: missing || deleted,
					onClick: () => { if (!missing && !deleted) setOpen(true); },
				},
					h("span", { className: "bk-chip-ico", "aria-hidden": "true" }, h("svg", { viewBox: "0 0 24 24", width: 11, height: 11, fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" }, h("path", { d: bookmarkPath }))),
					h("span", { className: "bk-chip-t" }, chipLabel),
				),
				open && !missing ? h(Overlay, {
					sessionId: card?.sessionId ?? sessionId,
					anchorId,
					onClose: () => setOpen(false),
				}) : null,
			);
		}

		/* --------------------------------------------------------------- mark */

		const bookmarkPath = "m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z";
		const iconProps = {
			viewBox: "0 0 24 24",
			width: 16,
			height: 16,
			fill: "none",
			stroke: "currentColor",
			strokeWidth: 1.7,
			strokeLinecap: "round",
			strokeLinejoin: "round",
			"aria-hidden": "true",
		};
		const bookmarkPlus = h("svg", iconProps,
			h("path", { d: bookmarkPath }),
			h("path", { d: "M12 7v6" }),
			h("path", { d: "M15 10H9" }),
		);
		const bookmarkCheck = h("svg", iconProps,
			h("path", { d: bookmarkPath }),
			h("path", { d: "m9 10 2 2 4-4" }),
		);
		const glyphProps = {
			viewBox: "0 0 24 24",
			width: 16,
			height: 16,
			fill: "none",
			stroke: "currentColor",
			strokeWidth: 1.7,
			strokeLinecap: "round",
			strokeLinejoin: "round",
			"aria-hidden": "true",
		};
		const iconQuote = h("svg", glyphProps,
			h("path", { d: "M12 4v9" }),
			h("path", { d: "m8 9 4 4 4-4" }),
			h("path", { d: "M5 20h14" }),
		);
		// 「回到原对话」：一个回车箭头，和定位/坐标无关
		const iconLocate = h("svg", glyphProps,
			h("path", { d: "M20 5v7a3 3 0 0 1-3 3H6" }),
			h("path", { d: "m10 11-4 4 4 4" }),
		);
		const iconCheck = h("svg", glyphProps, h("path", { d: "m5 12 4 4L19 6" }));
		const iconUndo = h("svg", glyphProps,
			h("path", { d: "M9 14 4 9l5-5" }),
			h("path", { d: "M4 9h10a5 5 0 0 1 0 10h-3" }),
		);
		const iconTrash = h("svg", glyphProps,
			h("path", { d: "M5 7h14" }),
			h("path", { d: "M9.5 7V5h5v2" }),
			h("path", { d: "m7 7 1 13h8l1-13" }),
		);
		const closeIcon = h("svg", {
			viewBox: "0 0 24 24",
			width: 16,
			height: 16,
			fill: "none",
			stroke: "currentColor",
			strokeWidth: 1.7,
			strokeLinecap: "round",
			"aria-hidden": "true",
		},
			h("path", { d: "M6 6l12 12M18 6 6 18" }),
		);

		// 面板/设置里的工具图标：一律 16px、1.7 描边，不再混用 ↻ ⚙ ⇥ 这类文字符号
		function uiIcon(children, size = 16) {
			return h("svg", {
				viewBox: "0 0 24 24",
				width: size,
				height: size,
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.7,
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": "true",
			}, ...children);
		}
		const icoRefresh = uiIcon([
			h("path", { key: "a", d: "M21 12a9 9 0 1 1-2.64-6.36" }),
			h("path", { key: "b", d: "M21 3v6h-6" }),
		]);
		const icoGear = uiIcon([
			h("circle", { key: "c", cx: 12, cy: 12, r: 3 }),
			h("path", { key: "p", d: "M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1" }),
		]);
		const icoDock = uiIcon([
			h("path", { key: "a", d: "M4 12h9" }),
			h("path", { key: "b", d: "m9 8 4 4-4 4" }),
			h("path", { key: "c", d: "M20 4v16" }),
		]);
		const icoMax = uiIcon([
			h("path", { key: "a", d: "M8 3H5a2 2 0 0 0-2 2v3" }),
			h("path", { key: "b", d: "M16 3h3a2 2 0 0 1 2 2v3" }),
			h("path", { key: "c", d: "M8 21H5a2 2 0 0 1-2-2v-3" }),
			h("path", { key: "d", d: "M16 21h3a2 2 0 0 0 2-2v-3" }),
		]);
		const icoRestore = uiIcon([
			h("rect", { key: "a", x: 3, y: 8, width: 13, height: 13, rx: 2 }),
			h("path", { key: "b", d: "M8 8V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-3" }),
		]);
		const icoSearch = uiIcon([
			h("circle", { key: "a", cx: 11, cy: 11, r: 7 }),
			h("path", { key: "b", d: "m20 20-3.6-3.6" }),
		], 15);
		const icoBack = uiIcon([h("path", { key: "a", d: "m15 18-6-6 6-6" })]);
		const icoDownload = uiIcon([
			h("path", { key: "a", d: "M12 3v12" }),
			h("path", { key: "b", d: "m7 10 5 5 5-5" }),
			h("path", { key: "c", d: "M5 21h14" }),
		], 14);
		const icoAlert = uiIcon([
			h("circle", { key: "a", cx: 12, cy: 12, r: 9 }),
			h("path", { key: "b", d: "M12 8v5" }),
			h("path", { key: "c", d: "M12 16.5h.01" }),
		]);
		const icoBookmarkBig = h("svg", { ...iconProps, width: 20, height: 20 },
			h("path", { d: bookmarkPath }),
		);
		const icoPage = uiIcon([
			h("rect", { key: "a", x: 3, y: 4, width: 18, height: 16, rx: 2 }),
			h("path", { key: "b", d: "M9 4v16" }),
			h("path", { key: "c", d: "M12 9h6M12 13h6" }),
		]);
		const icoChevronUp = uiIcon([h("path", { key: "a", d: "m18 15-6-6-6 6" })]);

		// 每轮尾部：左侧给已标回复画竖条（点开详情），并列出这一轮引用过的卡片
		// 竖条装饰器：一个会话可能几十个轮次，共用一个观察者，
		// 不然每个轮次都挂一个 MutationObserver 在 body 上筛。
		const railEntries = new Map(); // turn -> { card, open }
		const railNodes = new Map();   // turn -> { row, rail }
		let railObserver = null;
		let railFrame = 0;

		function railDetach(node) {
			node.rail.remove();
			if (node.row.dataset.bkRailPos === "1") {
				node.row.style.position = "";
				delete node.row.dataset.bkRailPos;
			}
		}

		function railSync() {
			railFrame = 0;
			if (!entryEnabled(MARK_RAIL_KEY)) {
				for (const node of railNodes.values()) railDetach(node);
				railNodes.clear();
				return;
			}
			for (const [turn, entry] of railEntries) {
				const existing = railNodes.get(turn);
				if (existing && existing.row.isConnected && existing.row.querySelector(":scope > .bk-rail")) continue;
				if (existing) {
					railDetach(existing);
					railNodes.delete(turn);
				}
				const rows = [...document.querySelectorAll(`[data-chat-turn="${turn}"]`)];
				const kind = entry.card.bindKind === "user" ? "user" : "assistant-step";
				const candidates = rows.filter(row => row.getAttribute("data-chat-flow-kind") === kind
					&& row.getBoundingClientRect().height > 16);
				// 一条轮次里可能有多段，标在最后一段（最终回复）上
				const row = candidates[candidates.length - 1];
				if (!row) continue;
				if (getComputedStyle(row).position === "static") {
					row.style.position = "relative";
					row.dataset.bkRailPos = "1";
				}
				const rail = document.createElement("button");
				rail.type = "button";
				rail.className = "bk-rail";
				const railLabel = plainTitle(entry.card.title) || "未命名卡片";
				rail.title = `已标卡：${railLabel}`;
				rail.setAttribute("aria-label", `打开标卡：${railLabel}`);
				rail.addEventListener("click", event => {
					event.stopPropagation();
					railEntries.get(turn)?.open?.(entry.card.anchorId);
				});
				row.appendChild(rail);
				railNodes.set(turn, { row, rail });
			}
			for (const [turn, node] of [...railNodes]) {
				if (!railEntries.has(turn) || !node.row.isConnected) {
					railDetach(node);
					railNodes.delete(turn);
				}
			}
		}

		function railSchedule() {
			if (railFrame) return;
			// 滚动时宿主每帧都在改 body；节流到 80ms，避免观察者跟着每帧跑
			railFrame = setTimeout(() => { railFrame = 0; railSync(); }, 80);
		}

		function railWatch() {
			if (railObserver) return;
			railObserver = new MutationObserver(railSchedule);
			railObserver.observe(document.body, { childList: true, subtree: true });
		}

		function TurnTailContribution(props) {
			const { sessionId } = props;
			const store = useStore(sessionId);
			const turn = Number(props.turn?.turn ?? props.turn);
			const anchors = useAnchors(sessionId);
			// 引用的卡片可能在别的会话里，总览里也找一遍
			const overviewState = useOverview(store.loaded);
			const [openId, setOpenId] = useState(null);
			const [, force] = useState(0);
			const settingsTick = useSettingsTick();

			useEffect(() => {
				if (!Number.isSafeInteger(turn)) return undefined;
				const listener = () => force(value => value + 1);
				const set = turnListeners(turn);
				set.add(listener);
				return () => {
					set.delete(listener);
					if (set.size === 0) turnRefListeners.delete(turn);
				};
			}, [turn]);

			// 寄存到共享的竖条管理器；管理器会等虚拟列表把行挂上来再画
			useEffect(() => {
				if (!Number.isSafeInteger(turn)) return undefined;
				const mine = anchors.filter(card => card.turn === turn);
				if (mine.length === 0) return undefined;
				railEntries.set(turn, { card: mine[0], open: setOpenId });
				railWatch();
				railSchedule();
				return () => {
					railEntries.delete(turn);
					railSchedule();
				};
			}, [turn, anchors, settingsTick]);

			const refIds = turnRefs.get(turn);
			const refCards = refIds && entryEnabled(MARK_REFS_KEY)
				? [...refIds.keys()]
					.map(id => anchors.find(card => card.anchorId === id)
						?? overviewState.anchors.find(card => card.anchorId === id))
					.filter(Boolean)
				: [];

			const openCard = openId ? refCards.find(card => card.anchorId === openId) : null;
			return h(react.Fragment, null,
				refCards.length
					? h("div", { className: "bk-refs" },
						h("span", null, "引用了"),
						refCards.map(card => {
							const label = plainTitle(card.title) || "（无标题）";
							return h("button", {
								key: card.anchorId,
								type: "button",
								className: "bk-ref",
								title: label,
					"aria-label": deleted ? `已删除的标卡：${chipLabel}` : `打开标卡：${chipLabel}`,
								onClick: () => setOpenId(card.anchorId),
							},
								h("span", { "aria-hidden": "true", style: { display: "inline-flex", alignItems: "center" } }, h("svg", { viewBox: "0 0 24 24", width: 11, height: 11, fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" }, h("path", { d: bookmarkPath }))),
								h("span", { className: "t" }, label),
							);
						}),
					)
					: null,
				// 引用可能来自别的会话，弹层要按卡片自己的会话取数据
				openId ? h(Overlay, { sessionId: openCard?.sessionId ?? sessionId, anchorId: openId, onClose: () => setOpenId(null) }) : null,
			);
		}

		// 新建卡片先确认，不点「创建卡片」不会写库
		// 新建标卡：先读这一轮原文，再渲染和编辑态同一套字段；取消不写库
		function CreateCardModal(props) {
			const { sessionId, messageId, anchors, onClose, onExisting } = props;
			const [state, setState] = useState({ loading: true, error: "", preview: null });
			const [saving, setSaving] = useState(false);
			const modalRef = useRef(null);
			const requestClose = () => { if (!saving) onClose?.(); };
			useFocusTrap(modalRef, requestClose);
			useScrollLock();
			useEffect(() => {
				let cancelled = false;
				setState({ loading: true, error: "", preview: null });
				post("preview", { sessionId, messageId }).then(payload => {
					if (cancelled) return;
					if (payload?.existing?.anchorId) { onExisting?.(payload.existing.anchorId); return; }
					setState({ loading: false, error: "", preview: payload.preview });
				}).catch(failure => {
					if (!cancelled) setState({ loading: false, error: friendlyError(failure), preview: null });
				});
				return () => { cancelled = true; };
			}, [sessionId, messageId]);
			const preview = state.preview;
			const text = preview?.sources?.reply?.text || preview?.sources?.question?.text || "";
			const draft = preview ? {
				anchorId: "",
				sessionId,
				messageId: preview.messageId || messageId,
				turn: preview.turn,
				bindKind: "assistant",
				range: preview.range || "reply",
				sources: preview.sources,
				snapshot: { text, chars: text.length },
				title: preview.title,
				note: "",
				tags: [],
				status: "open",
				parentId: "__auto",
				relatedIds: [],
			} : null;
			return reactDom.createPortal(
				h("div", {
					className: "bk-overlay bk-as-drawer",
					onMouseDown: event => { if (!saving && event.target === event.currentTarget) requestClose(); },
				},
					h("div", {
						className: "bk-modal bk-modal-detail bk-drawer",
						ref: modalRef,
						role: "dialog",
						"aria-modal": "true",
						"aria-labelledby": "bk-create-title",
						tabIndex: -1,
					},
						h("div", { className: "bk-mhead" },
							h("b", { id: "bk-create-title" }, "新建标卡"),
							h("button", { type: "button", className: "bk-close", onClick: requestClose, title: "取消", "aria-label": "取消" }, closeIcon),
						),
						state.loading
							? h("div", { className: "bk-mark-body" }, h("div", { className: "bk-hint" }, "正在读取这一轮原文…"))
							: state.error
								? h("div", { className: "bk-mark-body" },
									h("div", { className: "bk-warn", role: "alert" }, state.error),
									h("div", { className: "bk-modal-foot" }, h("button", { type: "button", className: "bk-btn", onClick: onClose }, "关闭")),
								)
								: draft
									? h(CardShell, {
										mode: "create",
										sessionId,
										card: draft,
										anchors,
										overlay: true,
										onClose,
										onCreated: anchor => props.onCreated?.(anchor),
									onBusyChange: setSaving,
									})
									: null,
					),
				),
				document.body,
			);
		}

		function MarkDialog(props) {
			const { sessionId, messageId, onCancel, onCreated } = props;
			const [title, setTitle] = useState("");
			const [busy, setBusy] = useState(false);
			const [error, setError] = useState("");
			const modalRef = useRef(null);
			const cancel = () => { if (!busy) onCancel(); };
			useFocusTrap(modalRef, cancel);
			useScrollLock();

			const create = async () => {
				if (busy) return;
				setBusy(true);
				setError("");
				try {
					const payload = await post("create", {
						sessionId,
						messageId,
						bindKind: "assistant",
						autoParent: readPref(AUTO_PARENT_KEY, "true") !== "false",
						title: title.trim() || undefined,
					});
					await load(sessionId);
					toast("已创建标卡");
					onCreated?.(payload.anchor);
				} catch (failure) {
					setError(friendlyError(failure));
				} finally {
					setBusy(false);
				}
			};

			return reactDom.createPortal(
				h("div", {
					className: "bk-overlay",
					onMouseDown: event => { if (event.target === event.currentTarget) cancel(); },
				},
					h("div", {
						className: "bk-modal bk-modal-sm",
						ref: modalRef,
						role: "dialog",
						"aria-modal": "true",
						"aria-labelledby": "bk-mark-title",
						tabIndex: -1,
					},
						h("div", { className: "bk-mhead" },
							h("b", { id: "bk-mark-title" }, "标为卡片？"),
							h("button", { type: "button", className: "bk-close", onClick: cancel, title: "取消", "aria-label": "取消" }, closeIcon),
						),
						h("div", { className: "bk-mark-body" },
							h("p", null, "会把这一轮回复的原文保存成一张卡片。创建之后还可以继续改标题、备注和标签。"),
							h("label", { className: "bk-field" },
								h("span", { className: "bk-label" }, "标题（可留空）"),
								h("input", {
									className: "bk-input",
									value: title,
									onChange: event => setTitle(event.target.value),
									placeholder: "默认取回复第一行",
									maxLength: 120,
									"aria-label": "卡片标题",
								}),
							),
							error ? h("div", { className: "bk-warn", role: "alert" }, error) : null,
						),
						h("div", { className: "bk-modal-foot" },
							h("button", { type: "button", className: "bk-btn", disabled: busy, onClick: cancel }, "取消"),
							h("button", { type: "button", className: "bk-btn primary", disabled: busy, onClick: create }, busy ? "创建中…" : "创建卡片"),
						),
					),
				),
				document.body,
			);
		}

		function MarkReplyAction(props) {
			const { sessionId, messageId } = props;
			useComposer(props);
			const anchors = useAnchors(sessionId);
			useSettingsTick();
			const enabled = entryEnabled(ENTRY_MARK_KEY);
			const existing = anchors.find(item => item.messageId && String(item.messageId) === String(messageId));
			const [createOpen, setCreateOpen] = useState(false);
			const [openId, setOpenId] = useState(null);

			const open = () => {
				if (!sessionId || !messageId) return;
				if (existing) setOpenId(existing.anchorId);
				else setCreateOpen(true);
			};

			if (!enabled) return null;
			return h(react.Fragment, null,
				h("button", {
					type: "button",
					className: "bk-iconbtn" + (existing ? " marked" : ""),
					onClick: open,
					title: existing ? "编辑标卡" : "标为标卡",
					"aria-label": existing ? "编辑标卡" : "标为标卡",
				}, existing ? bookmarkCheck : bookmarkPlus),
				createOpen ? h(CreateCardModal, {
					sessionId,
					messageId,
					anchors,
					onClose: () => setCreateOpen(false),
					onExisting: anchorId => {
						setCreateOpen(false);
						setOpenId(anchorId);
					},
				}) : null,
				openId ? h(Overlay, { sessionId, anchorId: openId, onClose: () => setOpenId(null) }) : null,
			);
		}

		/* ------------------------------------------------------- entry points */

		const bookmarkPlain = h("svg", iconProps, h("path", { d: bookmarkPath }));

		// 会话头部入口（右侧工具栏）：书签 + 卡片数，点开右栏面板
		function SessionHeaderEntry(props) {
			const { sessionId } = props;
			useComposer(props);
			const anchors = useAnchors(sessionId);
			useSettingsTick();
			if (!entryEnabled(ENTRY_HEADER_KEY)) return null;
			const openCount = anchors.filter(card => card.status === "open").length;
			const total = anchors.length;
			const label = total === 0
				? "标卡：打开右栏面板"
				: `标卡：未完成 ${openCount} · 共 ${total} 张（打开右栏面板）`;
			return h("button", {
				className: "bk-hdrbtn",
				title: label,
				"aria-label": label,
				onClick: () => { if (!openPanel()) toast("右栏没打开：先选一个会话，或手动展开右栏", "error"); },
			},
				h("span", { style: { display: "inline-flex", width: 16, height: 16 }, "aria-hidden": "true" }, bookmarkPlain),
				total > 0 ? h("span", { className: "bk-hdrn" }, String(total)) : null,
			);
		}

		// 会话头部「费用明细」旁边的入口：窗口外链图标，点开独立窗口
		// 「在独立窗口打开」：书签主体和默认图标同一条 path，小窗必须落在书签的轮廓范围内
		// （连描边一起算，右边不越过 x=19）。右上用 mask 按描边外沿留 3 格空隙，
		// 16px 下约 2 像素；小窗不会和书签粘住，也不会探出主图标。
		let floatIconSeq = 0;
		function makeFloatIcon() {
			const maskId = `bk-float-mask-${++floatIconSeq}`;
			return h("svg", {
				viewBox: "0 0 24 24",
				width: 16,
				height: 16,
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.7,
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": "true",
			},
				h("defs", null,
					h("mask", { id: maskId, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: 24, height: 24 },
						h("rect", { x: 0, y: 0, width: 24, height: 24, fill: "#fff" }),
						h("rect", { x: 9.3, y: 0, width: 12.7, height: 12.5, rx: 2.8, fill: "#000" }),
					),
				),
				h("g", { mask: `url(#${maskId})` },
					h("path", { d: "m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" }),
				),
				h("rect", { x: 13.15, y: 3.85, width: 5, height: 4.8, rx: 1.1 }),
				h("path", { d: "M13.15 5.55h5" }),
			);
		}

		function FloatWindowEntry(props) {
			const { sessionId } = props;
			useComposer(props);
			const anchors = useAnchors(sessionId);
			useSettingsTick();
			if (!entryEnabled(ENTRY_FLOAT_KEY)) return null;
			const total = anchors.length;
			const openCount = anchors.filter(card => card.status === "open").length;
			const label = total === 0
				? "标卡：在独立窗口打开"
				: `标卡：在独立窗口打开（未完成 ${openCount} · 共 ${total} 张）`;
			return h("button", {
				className: "bk-hdrbtn bk-hdrbtn-icon",
				title: label,
				"aria-label": label,
				onClick: () => {
					// 插件自己的独立窗口：不经过右栏，也不受宿主浮层重置影响
					if (!openFloatWindow(sessionId)) toast("没能打开标卡窗口", "error");
				},
			}, makeFloatIcon());
		}

		// 会话显示区的轻量入口：平时是一颗小胶囊，点开是一排可横向滚动的卡片
		function ConversationStrip(props) {
			const { sessionId } = props;
			useComposer(props);
			const store = useStore(sessionId);
			const [frame, setFrame] = useState(null);
			const [open, setOpen] = useState(false);
			const [detailId, setDetailId] = useState(null);
			const cardsRef = useRef(null);
			const stripRef = useRef(null);
			const pillRef = useRef(null);
			const wasOpen = useRef(false);
			const badgeRef = useRef(null);
			const busyRef = useRef(false);
			const suppressPillClick = useRef(false);
			const [settingsOpen, setSettingsOpen] = useState(false);
			// 独立浮窗打开时条子/胶囊整体隐藏：只收起 open 会让胶囊留在界面上跟窗口打架
			const [suppressed, setSuppressed] = useState(false);
			const settingsTick = useSettingsTick();

			// 条子展开/收起时把焦点带过去、再带回来，键盘用户不会掉到 body 上
			useEffect(() => {
				if (open) {
					wasOpen.current = true;
					requestAnimationFrame(() => {
						const node = stripRef.current?.querySelector(".bk-strip-card, .bk-shelf-close");
						node?.focus?.({ preventScroll: true });
					});
				} else if (wasOpen.current) {
					requestAnimationFrame(() => pillRef.current?.focus?.({ preventScroll: true }));
				}
			}, [open]);

			// 从「全部」打开独立窗口后，关闭窗口把条子恢复出来
			useEffect(() => {
				const onStripOpen = event => {
					const sid = event.detail?.sessionId;
					if (!sid || sid === sessionId) setOpen(true);
				};
				window.addEventListener("biaoka:strip-open", onStripOpen);
				return () => window.removeEventListener("biaoka:strip-open", onStripOpen);
				}, [sessionId]);

				useEffect(() => {
					const onStripClose = () => setOpen(false);
					window.addEventListener("biaoka:strip-close", onStripClose);
					return () => window.removeEventListener("biaoka:strip-close", onStripClose);
				}, []);

			// 浮窗开关时整体收起/恢复条子，避免胶囊和窗口同时存在
			useEffect(() => {
				const onSuppress = event => setSuppressed(event.detail?.on === true);
				window.addEventListener("biaoka:strip-suppress", onSuppress);
				return () => window.removeEventListener("biaoka:strip-suppress", onSuppress);
			}, []);

			useEffect(() => {
				let observer = null;
				const hide = () => setFrame(previous => (previous === null ? previous : null));
				const measure = () => {
					if (busyRef.current) return;
					const element = document.querySelector("[data-conversation-scroll]");
					if (!element) { hide(); return; }
					if (observer) observer.observe(element);
					const rect = element.getBoundingClientRect();
					if (rect.width < 300 || rect.height < 140) { hide(); return; }
					// 详情/设置弹层打开时保持原位，不要把条子卸掉：
					// 条子里的详情弹层会随条子卸载而关闭，再触发测量 → 反复闪烁
					if (document.querySelector(".bk-overlay") !== null) return;
					const inset = rightSidebarLeft();
					const right = inset !== null && inset > rect.left + 240
						? Math.min(rect.right, inset)
						: rect.right;
					if (right - rect.left < 300) { hide(); return; }
					// 右栏盖在右上角时，胶囊不能落进去；探针打到自己的条/胶囊算正常
					const probe = document.elementFromPoint(right - 48, rect.top + 60);
					const own = probe && probe.closest ? probe.closest(".bk-strip, .bk-minipill") : null;
					if (probe === null || (!element.contains(probe) && own === null)) { hide(); return; }
					const align = readPref(STRIP_ALIGN_KEY, "right");
					const count = Math.min(6, Math.max(1, Number(readPref(STRIP_COUNT_KEY, "2")) || 2));
					const cardsW = count * STRIP_CARD_W + (count - 1) * STRIP_CARD_GAP;
					const convLeft = Math.round(rect.left);
					const convRight = Math.round(right);
					const available = Math.round(convRight - convLeft - 16);
					const rawW = readPref(STRIP_W_KEY, "");
					const customW = rawW === "" ? null : Number(rawW);
					const natural = customW !== null && Number.isFinite(customW) ? customW : cardsW + STRIP_PAD_W;
					const width = Math.min(
						Math.max(STRIP_MIN_W, Math.round(natural)),
						STRIP_MAX_W,
						Math.max(STRIP_MIN_W, available),
					);
					// 拖过左右边框后优先用记下的自定义左位置，否则按对齐方式
					const rawX = readPref(STRIP_X_KEY, "");
					const customRatio = rawX === "" ? null : Number(rawX);
					const custom = customRatio !== null && Number.isFinite(customRatio);
					let left;
					if (custom) {
						const free = Math.max(0, available - width);
						left = convLeft + 8 + Math.round(Math.max(0, Math.min(1, customRatio)) * free);
					} else {
						left = align === "left"
							? convLeft + 8
							: align === "center"
								? Math.round(convLeft + (convRight - convLeft - width) / 2)
								: convRight - 8 - width;
					}
					left = Math.max(convLeft + 8, Math.min(left, convRight - 8 - width));
					const convTop = Math.round(rect.top);
					const convHeight = Math.round(rect.height);
					const rawY = readPref(STRIP_Y_KEY, "");
					const customY = rawY === "" ? null : Number(rawY);
					const customYOk = customY !== null && Number.isFinite(customY);
					const freeY = Math.max(0, convTop + convHeight / 2 - (convTop + 8) - STRIP_H);
					// 没拖过时贴对话区顶部：条子常驻在顶端不跟着滚动跑，
					// 之前默认落在垂直中点，正文读到哪儿都被压住一截。
					const top = Math.round(convTop + 8 + (customYOk ? Math.max(0, Math.min(1, customY)) * freeY : 0));
					const pillXRaw = readPref(STRIP_PILL_X_KEY, "");
					const pillYRaw = readPref(STRIP_PILL_Y_KEY, "");
					const pillCX = pillXRaw === "" ? null : Number(pillXRaw);
					const pillCY = pillYRaw === "" ? null : Number(pillYRaw);
					const pillCustomX = pillCX !== null && Number.isFinite(pillCX);
					const pillCustomY = pillCY !== null && Number.isFinite(pillCY);
					const freePX = Math.max(0, convRight - convLeft - 16 - STRIP_PILL_W);
					const freePY = Math.max(0, convHeight / 2 - 8 - STRIP_PILL_H);
					let pillLeft = pillCustomX
						? convLeft + 8 + Math.round(Math.max(0, Math.min(1, pillCX)) * freePX)
						: align === "left"
							? convLeft + 8
							: align === "center"
								? Math.round(convLeft + (convRight - convLeft - STRIP_PILL_W) / 2)
								: convRight - 8 - STRIP_PILL_W;
					pillLeft = Math.max(convLeft + 8, Math.min(pillLeft, convRight - 8 - STRIP_PILL_W));
					// 胶囊没拖过时的默认纵向位置也要独立：不读条子的 top，否则拖条子会带着胶囊一起走
					// 没拖过时默认落在对话区右侧、垂直居中：不压住回复的第一行
					let pillTop = pillCustomY
						? convTop + 8 + Math.round(Math.max(0, Math.min(1, pillCY)) * freePY)
						: convTop + Math.round(Math.max(8, convHeight / 2 - STRIP_PILL_H / 2));
					pillTop = Math.max(convTop + 8, Math.min(pillTop, convTop + convHeight / 2 - STRIP_PILL_H));
					const next = {
						top, left, width, convLeft, convRight, convTop, convHeight, align, custom, customY: customYOk,
						pillLeft, pillTop, pillCustomX, pillCustomY,
					};
					setFrame(previous => {
						if (previous !== null
							&& previous.top === next.top
							&& previous.left === next.left
							&& previous.width === next.width
							&& previous.convLeft === next.convLeft
							&& previous.convRight === next.convRight
							&& previous.convTop === next.convTop
							&& previous.convHeight === next.convHeight
							&& previous.align === next.align
							&& previous.custom === next.custom
							&& previous.customY === next.customY
							&& previous.pillLeft === next.pillLeft
							&& previous.pillTop === next.pillTop
							&& previous.pillCustomX === next.pillCustomX
							&& previous.pillCustomY === next.pillCustomY) return previous;
						return next;
					});
				};
				measure();
				observer = new ResizeObserver(measure);
				observer.observe(document.body);
				// 宿主滚动时 body 会被高频改动；测量节流到 120ms，避免每帧 setState 造成滚动卡顿
				let timer = 0;
				const schedule = () => {
					if (timer) return;
					timer = setTimeout(() => { timer = 0; measure(); }, 120);
				};
				const mutations = new MutationObserver(schedule);
				mutations.observe(document.body, { childList: true, subtree: true });
				window.addEventListener("resize", measure);
				return () => {
					observer.disconnect();
					mutations.disconnect();
					if (timer) clearTimeout(timer);
					window.removeEventListener("resize", measure);
				};
			}, [sessionId, open, settingsTick]);

			// 竖向滚轮改横向：目标位置按滚轮累计，帧动画快速追过去。
			// 不做 scrollTo(smooth) 的重新起步动画，所以既平滑又跟手。
			useEffect(() => {
				const node = cardsRef.current;
				if (!node) return undefined;
				const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
				let target = node.scrollLeft;
				let raf = 0;
				const step = () => {
					const current = node.scrollLeft;
					const delta = target - current;
					if (Math.abs(delta) < 0.5) {
						node.scrollLeft = target;
						raf = 0;
						return;
					}
					node.scrollLeft = current + delta * 0.38;
					raf = requestAnimationFrame(step);
				};
				const onWheel = event => {
					if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
					if (node.scrollWidth <= node.clientWidth + 1) return;
					event.preventDefault();
					if (!raf) target = node.scrollLeft;
					const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
					target = Math.max(0, Math.min(node.scrollWidth - node.clientWidth, target + delta));
					if (reduce) {
						node.scrollLeft = target;
						raf = 0;
						return;
					}
					if (!raf) raf = requestAnimationFrame(step);
				};
				const onScroll = () => { if (!raf) target = node.scrollLeft; };
				node.addEventListener("wheel", onWheel, { passive: false });
				node.addEventListener("scroll", onScroll, { passive: true });
				return () => {
					node.removeEventListener("wheel", onWheel);
					node.removeEventListener("scroll", onScroll);
					if (raf) cancelAnimationFrame(raf);
				};
			}, [open]);

			// 拖/缩放期间只改条子的 inline style，不 setState：
			// 否则每个 pointermove 都会重渲染整排卡片，看起来闪和卡。
			const startResize = (event, side) => {
				if (event.button !== 0) return;
				const strip = stripRef.current;
				const badge = badgeRef.current;
				if (!strip || !frame) return;
				event.preventDefault();
				busyRef.current = true;
				if (badge) { badge.style.display = "inline-block"; badge.textContent = `${Math.round(frame.width)}px`; }
				const startX = event.clientX;
				const startWidth = strip.getBoundingClientRect().width;
				const startLeft = frame.left;
				const { convLeft, convRight } = frame;
				const available = convRight - convLeft - 16;
				let last = { width: startWidth, left: startLeft };
				const onMove = moveEvent => {
					const dx = moveEvent.clientX - startX;
					const raw = side === "right" ? startWidth + dx : startWidth - dx;
					const width = Math.min(Math.max(STRIP_MIN_W, Math.round(raw)), STRIP_MAX_W, Math.max(STRIP_MIN_W, available));
					let left = side === "right" ? startLeft : startLeft + startWidth - width;
					left = Math.max(convLeft + 8, Math.min(left, convRight - 8 - width));
					last = { width, left };
					strip.style.width = `${width}px`;
					strip.style.left = `${left}px`;
					if (badge) badge.textContent = `${width}px`;
				};
				const onUp = () => {
					window.removeEventListener("pointermove", onMove);
					window.removeEventListener("pointerup", onUp);
					window.removeEventListener("pointercancel", onUp);
					document.body.style.userSelect = "";
					busyRef.current = false;
					if (badge) badge.style.display = "none";
					if (last.width !== startWidth || last.left !== startLeft) {
						writePref(STRIP_W_KEY, String(Math.round(last.width)));
						const free = Math.max(1, convRight - convLeft - 16 - last.width);
						const ratio = Math.max(0, Math.min(1, (last.left - convLeft - 8) / free));
						writePref(STRIP_X_KEY, ratio.toFixed(4));
						window.dispatchEvent(new Event("biaoka:settings"));
					}
				};
				document.body.style.userSelect = "none";
				window.addEventListener("pointermove", onMove);
				window.addEventListener("pointerup", onUp);
				window.addEventListener("pointercancel", onUp);
			};

			// 拖标题行移动条子锚点，限制在对话区上半部分
			const startStripDrag = event => {
				if (event.button !== 0) return;
				if (event.target.closest?.("button")) return;
				const strip = stripRef.current;
				if (!strip || !frame) return;
				const startX = event.clientX;
				const startY = event.clientY;
				const baseLeft = frame.left;
				const baseTop = frame.top;
				const { convLeft, convRight, convTop, convHeight } = frame;
				const width = frame.width;
				const maxTop = Math.max(convTop + 8, convTop + convHeight / 2 - STRIP_H);
				let last = null;
				let armed = false;
				const onMove = moveEvent => {
					const dx = moveEvent.clientX - startX;
					const dy = moveEvent.clientY - startY;
					if (!armed && Math.abs(dx) + Math.abs(dy) < 4) return;
					if (!armed) { armed = true; busyRef.current = true; }
					const left = Math.max(convLeft + 8, Math.min(baseLeft + dx, convRight - 8 - width));
					const top = Math.max(convTop + 8, Math.min(baseTop + dy, maxTop));
					last = { left: Math.round(left), top: Math.round(top) };
					strip.style.left = `${last.left}px`;
					strip.style.top = `${last.top}px`;
				};
				const onUp = () => {
					window.removeEventListener("pointermove", onMove);
					window.removeEventListener("pointerup", onUp);
					window.removeEventListener("pointercancel", onUp);
					document.body.style.userSelect = "";
					busyRef.current = false;
					if (last) {
						const freeX = Math.max(1, convRight - convLeft - 16 - width);
						const freeY = Math.max(1, convHeight / 2 - 8 - STRIP_H);
						writePref(STRIP_X_KEY, Math.max(0, Math.min(1, (last.left - convLeft - 8) / freeX)).toFixed(4));
						writePref(STRIP_Y_KEY, Math.max(0, Math.min(1, (last.top - convTop - 8) / freeY)).toFixed(4));
						window.dispatchEvent(new Event("biaoka:settings"));
					}
				};
				document.body.style.userSelect = "none";
				window.addEventListener("pointermove", onMove);
				window.addEventListener("pointerup", onUp);
				window.addEventListener("pointercancel", onUp);
			};

			// 胶囊也能拖：4px 内算点击（展开），超过算移动
			const startPillDrag = event => {
				if (event.button !== 0) return;
				if (!frame) return;
				const pill = pillRef.current;
				if (!pill) return;
				const startX = event.clientX;
				const startY = event.clientY;
				const rect = pill.getBoundingClientRect();
				const { convLeft, convRight, convTop, convHeight } = frame;
				const maxTop = Math.max(convTop + 8, convTop + convHeight / 2 - STRIP_H);
				let moved = false;
				let last = null;
				const onMove = moveEvent => {
					const dx = moveEvent.clientX - startX;
					const dy = moveEvent.clientY - startY;
					if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
					if (!moved) { moved = true; busyRef.current = true; }
					const left = Math.max(convLeft + 8, Math.min(rect.left + dx, convRight - 8 - STRIP_PILL_W));
					const top = Math.max(convTop + 8, Math.min(rect.top + dy, maxTop));
					last = { left: Math.round(left), top: Math.round(top) };
					pill.style.left = `${last.left}px`;
					pill.style.top = `${last.top}px`;
					pill.style.right = "auto";
					pill.style.transform = "none";
				};
				const onUp = () => {
					window.removeEventListener("pointermove", onMove);
					window.removeEventListener("pointerup", onUp);
					window.removeEventListener("pointercancel", onUp);
					document.body.style.userSelect = "";
					if (!moved) return;
					busyRef.current = false;
					suppressPillClick.current = true;
					setTimeout(() => { suppressPillClick.current = false; }, 400);
					if (last) {
						const freePX = Math.max(1, convRight - convLeft - 16 - STRIP_PILL_W);
						const freePY = Math.max(1, convHeight / 2 - 8 - STRIP_PILL_H);
						writePref(STRIP_PILL_X_KEY, Math.max(0, Math.min(1, (last.left - convLeft - 8) / freePX)).toFixed(4));
						writePref(STRIP_PILL_Y_KEY, Math.max(0, Math.min(1, (last.top - convTop - 8) / freePY)).toFixed(4));
						window.dispatchEvent(new Event("biaoka:settings"));
					}
				};
				document.body.style.userSelect = "none";
				window.addEventListener("pointermove", onMove);
				window.addEventListener("pointerup", onUp);
				window.addEventListener("pointercancel", onUp);
			};

			// 详情弹层独立于条子的显隐：条子因为宽度/位置暂时不画时，弹层也要留着，
			// 否则弹层随条子卸载 → 再挂载 → 一直闪。
			const detail = detailId && sessionId && store.loaded && store.anchors.some(item => item.anchorId === detailId)
				? h(Overlay, { sessionId, anchorId: detailId, onClose: () => setDetailId(null) })
				: null;
			if (!entryEnabled(ENTRY_STRIP_KEY) || !sessionId || !store.loaded || suppressed) return detail;
			if (store.anchors.length === 0) return detail;
			if (!frame) return detail;

			const openCards = store.anchors.filter(card => card.status === "open");
			const shown = openCards.length > 0 ? openCards : store.anchors.filter(card => card.status !== "arch");

			const baseStyle = { top: frame.top, left: frame.left, width: frame.width };
			const blurRaw = Number(readPref(STRIP_BLUR_KEY, "10"));
			const blur = Number.isFinite(blurRaw) ? Math.max(0, Math.min(24, blurRaw)) : 10;
			const opacityRaw = Number(readPref(STRIP_OPACITY_KEY, "90"));
			const opacity = Number.isFinite(opacityRaw) ? Math.max(30, Math.min(100, opacityRaw)) : 90;
			const stripStyle = {
				...baseStyle,
				background: `rgba(28,30,36,${(opacity / 100).toFixed(3)})`,
				backdropFilter: `blur(${blur}px)`,
			};
			const pillStyle = { top: frame.pillTop, left: frame.pillLeft };
			const body = open
				? h("div", {
					className: "bk-strip",
					style: stripStyle,
					ref: stripRef,
					id: "bk-strip",
					role: "region",
					"aria-label": "标卡快捷条",
					onKeyDown: event => {
						if (event.key === "Escape") {
							event.preventDefault();
							event.stopPropagation();
							setOpen(false);
						}
					},
				},
					h("div", {
						className: "bk-strip-edge left",
						role: "separator",
						"aria-orientation": "vertical",
						"aria-label": "拖动调整标卡条宽度",
						onPointerDown: event => startResize(event, "left"),
					}),
					h("div", {
						className: "bk-strip-edge right",
						role: "separator",
						"aria-orientation": "vertical",
						"aria-label": "拖动调整标卡条宽度",
						onPointerDown: event => startResize(event, "right"),
					}),
					h("span", { className: "bk-strip-resize-badge", ref: badgeRef, style: { display: "none" } }),

					h("div", { className: "bk-strip-top", onPointerDown: startStripDrag },
						h("span", { className: "bk-strip-grip", "aria-hidden": "true" }),
						h("span", { className: "bk-strip-label" }, "标卡"),
						h("div", { className: "bk-strip-acts" },
							h("button", {
								type: "button",
								className: "bk-icon",
								title: "标卡条显示",
								"aria-label": "标卡条显示",
								onClick: () => setSettingsOpen(true),
							}, icoGear),
							h("button", {
								type: "button",
								className: "bk-shelf-all",
								"aria-label": `在独立窗口打开全部 ${store.anchors.length} 张标卡`,
								onClick: () => {
									setOpen(false);
									// 「全部」直接开独立窗口；关闭窗口后把条子恢复出来
									if (!openFloatWindow(sessionId, { restoreStrip: true })) toast("没能打开标卡窗口", "error");
								},
							}, `全部 ${store.anchors.length}`),
							h("button", {
								type: "button",
								className: "bk-icon",
								title: "收起",
								"aria-label": "收起标卡条",
								onClick: () => setOpen(false),
							}, icoChevronUp),
						),
					),
					h("div", { className: "bk-strip-cards", ref: cardsRef },
						shown.map(item => {
							const label = plainTitle(item.title) || "（无标题）";
							return h("button", {
								key: item.anchorId,
								type: "button",
								className: "bk-strip-card",
								title: label,
								"aria-label": `打开卡片：${label}`,
								draggable: true,
								onDragStart: event => {
									const token = tokenFor(item);
									event.dataTransfer.effectAllowed = "copy";
									event.dataTransfer.setData("text/plain", `${token} `);
									event.dataTransfer.setData("application/x-biaoka-token", token);
									event.dataTransfer.setData("application/x-biaoka-anchor", item.anchorId);
								},
								onClick: () => setDetailId(item.anchorId),
							},
								h("span", { className: "bk-strip-title" }, label),
								h("span", { className: "bk-strip-meta" }, `第 ${item.turn} 轮 · ${relativeTime(item.createdAt)}`),
							);
						}),
					),
				)
				: h("button", {
					type: "button",
					className: "bk-minipill",
					style: pillStyle,
					ref: pillRef,
					title: "展开标卡条（可拖动）",
					"aria-label": `展开标卡条，共 ${store.anchors.length} 张`,
					"aria-controls": "bk-strip",
					onPointerDown: startPillDrag,
					onClick: () => {
						if (suppressPillClick.current) {
							suppressPillClick.current = false;
							return;
						}
						setOpen(true);
					},
				}, `标卡 ${store.anchors.length}`);

			return h(react.Fragment, null,
				reactDom.createPortal(body, document.body),
				detail,
				settingsOpen ? h(StripSettingsOverlay, { onClose: () => setSettingsOpen(false) }) : null,
			);
		}

		// 会话头部的整页入口：内容和左栏「标卡」入口一样
		function SessionPageEntry(props) {
			useComposer(props);
			useSettingsTick();
			if (!entryEnabled(ENTRY_PAGE_KEY)) return null;
			return h("button", {
				className: "bk-hdrbtn bk-hdrbtn-icon",
				title: "标卡：打开整页",
				"aria-label": "标卡：打开整页",
				onClick: () => { if (!openBiaokaPage()) toast("没能打开标卡页", "error"); },
			}, icoPage);
		}

		function SessionHeaderSlot(props) {
			return h(react.Fragment, null,
				h(SessionPageEntry, props),
				h(SessionHeaderEntry, props),
				h(ConversationStrip, props),
			);
		}

		// 从 selector 往上找到第一个有实际盒子的祖先（slot 宿主是 display:contents）
		// 右栏只有真正展开时才算占位；收起后它的宽度还在，不能拿它当遮挡
		function rightSidebarLeft() {
			const panel = document.querySelector("[data-sidebar-right-panel]");
			if (!panel || !panel.hasAttribute("data-sidebar-right-open")) return null;
			if (getComputedStyle(panel).display === "none") return null;
			const rect = panel.getBoundingClientRect();
			return rect.width > 40 ? rect.left : null;
		}

		function boxOf(selector) {
			let node = document.querySelector(selector);
			while (node) {
				const rect = node.getBoundingClientRect();
				if (rect.width > 0 && rect.height > 0) return rect;
				node = node.parentElement;
			}
			return null;
		}

		// 会话头部「标卡」页签的内容：复用面板组件，默认看本会话。
		// 它是页面而不是聊天视图：激活时收起输入框、右栏和悬浮条，避免下面还挂着一个输入框。
		function BiaokaView(props) {
			useEffect(() => {
				document.body.classList.add("bk-biaoka-view-on");
				return () => document.body.classList.remove("bk-biaoka-view-on");
			}, []);
			return h("div", { className: "bk-viewwrap" }, h(Panel, { ...props, mode: "view" }));
		}

		// 「标卡」整页：主区 key 与 sidebar.panellist 的 id 必须同名。
		// 主区会伸到右栏下面，所以按右栏左边界算可用宽度，避免右侧被盖住。
		function BiaokaPage(props) {
			const ref = useRef(null);
			const [width, setWidth] = useState(0);
			// 整页保留右栏：页面宽度按右栏左边界算，右栏仍可正常展开 / 收起
			useEffect(() => {
				document.body.classList.add("bk-page-on");
				return () => document.body.classList.remove("bk-page-on");
			}, []);

			// 浮窗会飘在整页上面，进整页时关掉；右栏本身不动。
			useEffect(() => {
				const timer = setTimeout(() => {
					try {
						const sidebarNav = nav();
						for (const pane of document.querySelectorAll("[data-dockkit-float]")) {
							const tabId = pane.getAttribute("data-dockkit-content");
							const title = pane.querySelector('[data-slot="sidebar.right.pane.tab.title"]')?.textContent?.trim();
							if (title === "标卡" && tabId) sidebarNav?.close?.(tabId);
						}
					} catch { /* float may already be gone */ }
				}, 250);
				return () => clearTimeout(timer);
			}, []);
			useEffect(() => {
				const measure = () => {
					const main = boxOf('[data-slot="main"]');
					if (!main) return;
					const inset = rightSidebarLeft();
					const right = inset !== null && inset > main.left + 240 ? inset : main.right;
					setWidth(Math.max(320, Math.min(960, right - main.left - 28)));
				};
				measure();
				const observer = new ResizeObserver(measure);
				observer.observe(document.body);
				// 主区本身变宽（比如右栏收起）时也要重算
				let host = document.querySelector('[data-slot="main"]');
				while (host && host.getBoundingClientRect().width === 0) host = host.parentElement;
				if (host) observer.observe(host);
				const mutations = new MutationObserver(measure);
				mutations.observe(document.body, { childList: true, subtree: true });
				window.addEventListener("resize", measure);
				// 收起右栏有动画，补几次测量
				const timers = [120, 360, 800].map(delay => setTimeout(measure, delay));
				return () => {
					observer.disconnect();
					mutations.disconnect();
					window.removeEventListener("resize", measure);
					for (const timer of timers) clearTimeout(timer);
				};
			}, []);
			return h("div", {
				ref,
				className: "bk-pagewrap",
				style: { width: width > 0 ? `${width}px` : "100%", margin: "0 auto" },
			}, h(Panel, { ...props, mode: "page", sessionId: props.sessionId, useTabInfo: undefined }));
		}

		// 左栏图标行入口（与「插件市场 / 任务看板」同一排），点开整页
		// 右栏页签标题：标卡 + 未完成数
		function TabTitle(props) {
			const anchors = useAnchors(props?.sessionId);
			// 统一口径：页签、会话头部、悬浮胶囊、整页徽标都显示总张数
			const total = anchors.length;
			return h("span", { className: "bk-tabtitle" },
				"标卡",
				total > 0 ? h("span", { className: "bk-tabn" }, String(total)) : null,
			);
		}

		function BiaokaNavIcon(props) {
			const size = Number(props?.size) || 16;
			return h("svg", {
				width: size,
				height: size,
				viewBox: "0 0 24 24",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.7,
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": "true",
			}, h("path", { d: bookmarkPath }));
		}


		/* ----------------------------------------------------------- settings */

		// 回收站：删除是软删除，保留期内都能在这里恢复
		function TrashFold(props) {
			const { onChanged } = props;
			const [items, setItems] = useState(null);
			const [tick, setTick] = useState(0);
			const [busy, setBusy] = useState("");
			useEffect(() => {
				let alive = true;
				request("overview")
					.then(payload => {
						if (!alive) return;
						setItems(Array.isArray(payload?.deleted) ? payload.deleted : []);
					})
					.catch(() => { if (alive) setItems([]); });
				return () => { alive = false; };
			}, [tick]);
			const restore = async card => {
				if (busy) return;
				setBusy(card.anchorId);
				try {
					const payload = await post("restore", { sessionId: card.sessionId, anchorId: card.anchorId });
					toast(payload?.restored ? `已恢复「${plainTitle(card.title, 18) || "未命名"}」` : "这张卡已经恢复了");
					setTick(value => value + 1);
					onChanged?.();
				} catch (failure) {
					toast(friendlyError(failure));
				} finally {
					setBusy("");
				}
			};
			const list = items ?? [];
			return h("details", { className: "bk-fold", open: true },
				h("summary", null,
					h("span", null, "回收站"),
					h("span", { className: "bk-foldmeta" }, items === null ? "读取中" : `${list.length} 张`),
				),
				h("div", { className: "bk-foldbody" },
					list.length === 0
						? h("div", { className: "bk-hint", style: { padding: "6px 0" } }, "没有已删除的卡片。删除是软删除，保留期内都能恢复。")
						: list.slice(0, 60).map(card => h("div", { key: `${card.sessionId}:${card.anchorId}`, className: "bk-trashrow" },
							h("span", { className: "t" }, plainTitle(card.title) || "(无标题)"),
							h("span", { className: "d" }, card.sessionTitle || ""),
							h("button", {
								type: "button",
								disabled: busy === card.anchorId,
								onClick: () => restore(card),
							}, busy === card.anchorId ? "恢复中" : "恢复"),
						)),
				),
			);
		}

		function SettingsSection() {
			const [autoParent, setAutoParent] = useState(() => readPref(AUTO_PARENT_KEY, "true") !== "false");
			const [refMenu, setRefMenu] = useState(() => readPref(REF_MENU_KEY, "false") === "true");
			const [entries, setEntries] = useState(() => ({
				header: readPref(ENTRY_HEADER_KEY, "true") !== "false",
				page: readPref(ENTRY_PAGE_KEY, "false") === "true",
				strip: readPref(ENTRY_STRIP_KEY, "false") === "true",
				nav: readPref(ENTRY_NAV_KEY, "true") !== "false",
				mark: readPref(ENTRY_MARK_KEY, "true") !== "false",
				view: readPref(ENTRY_VIEW_KEY, "true") !== "false",
				float: readPref(ENTRY_FLOAT_KEY, "false") === "true",
			}));
			const [markers, setMarkers] = useState(() => ({
				rail: readPref(MARK_RAIL_KEY, "true") !== "false",
				refs: readPref(MARK_REFS_KEY, "true") !== "false",
			}));
			const [strip, setStrip] = useState(() => {
				const align = readPref(STRIP_ALIGN_KEY, "right");
				const count = Number(readPref(STRIP_COUNT_KEY, "2"));
				return {
					align: ["left", "center", "right"].includes(align) ? align : "right",
					count: Number.isFinite(count) ? Math.min(6, Math.max(1, count)) : 2,
				};
			});
			const [storage, setStorage] = useState(null);
			const [storageBusy, setStorageBusy] = useState(false);
			const [storageNote, setStorageNote] = useState("");
			const [cleanupAsk, setCleanupAsk] = useState(null);
			const [cleanupKey, setCleanupKey] = useState("older90");
			const [backfillBusy, setBackfillBusy] = useState(false);

			const applyStorage = payload => {
				if (!payload) return;
				if (Number.isFinite(Number(payload.retentionDays))) retentionDays = Number(payload.retentionDays);
				if (payload.backfill) backfillState = payload.backfill;
				setStorage(payload);
			};

			const refreshStorage = async () => {
				const payload = await request("storage");
				applyStorage(payload);
				return payload;
			};

			const changeRetention = async value => {
				if (storageBusy) return;
				const days = Number(value);
				setStorageBusy(true);
				setStorageNote("");
				try {
					const payload = await post("retention", { days });
					retentionDays = days;
					setStorage(previous => previous ? { ...previous, retentionDays: days } : previous);
					setStorageNote(`保留期已设为${retentionText(days)}${payload.removed ? `，清理 ${payload.removed} 张过期已删除卡片（${formatBytes(payload.freed)}）` : ""}`);
					refreshAllCards();
					try {
						await refreshStorage();
					} catch (failure) {
						setStorageNote(`保留期已保存，但刷新统计失败：${friendlyError(failure)}`);
					}
				} catch (failure) {
					setStorageNote(friendlyError(failure));
				} finally {
					setStorageBusy(false);
				}
			};

			const runCleanup = async () => {
				if (!cleanupAsk || storageBusy) return;
				const target = cleanupAsk;
				setStorageBusy(true);
				try {
					const payload = await post("cleanup", { key: target.key, confirm: true });
					if (payload.storage) applyStorage(payload.storage);
					else {
						try { await refreshStorage(); } catch { /* stats refresh is optional */ }
					}
					setStorageNote(`已清理「${target.label}」${payload.removed} 张，释放 ${formatBytes(payload.freed)}`);
					setCleanupAsk(null);
					refreshAllCards();
					toast(`已清理 ${payload.removed} 张标卡`);
				} catch (failure) {
					setStorageNote(friendlyError(failure));
				} finally {
					setStorageBusy(false);
				}
			};

			const runBackfill = async () => {
				if (backfillBusy) return;
				setBackfillBusy(true);
				setStorageNote("");
				try {
					const payload = await post("backfill", { force: true });
					backfillState = payload;
					setStorageNote(`已扫描 ${payload.files ?? 0} 个会话，记录 ${payload.hits ?? 0} 次引用`);
					refreshAllCards();
					toast("历史引用补扫完成");
					try {
						await refreshStorage();
					} catch (failure) {
						setStorageNote(`补扫完成，但刷新统计失败：${friendlyError(failure)}`);
					}
				} catch (failure) {
					setStorageNote(friendlyError(failure));
				} finally {
					setBackfillBusy(false);
				}
			};
			useEffect(() => {
				refreshStorage().catch(failure => setStorageNote(friendlyError(failure)));
			}, []);

			// 后台补扫没有推送：设置页短暂轮询到标记出现，避免一直显示「正在补扫」
			useEffect(() => {
				if (backfillState?.at) return undefined;
				let tries = 0;
				const timer = setInterval(async () => {
					tries += 1;
					try {
						const payload = await request("storage");
						applyStorage(payload);
						if (payload.backfill || tries >= 10) clearInterval(timer);
					} catch {
						if (tries >= 10) clearInterval(timer);
					}
				}, 3000);
				return () => clearInterval(timer);
			}, []);


			const toggleMarker = (key, value) => {
				setMarkers(previous => ({ ...previous, [key]: value }));
			};

			const toggleEntry = (key, value) => {
				setEntries(previous => ({ ...previous, [key]: value }));
			};

			useEffect(() => {
				writePref(AUTO_PARENT_KEY, autoParent);
				writePref(ENTRY_HEADER_KEY, entries.header);
				writePref(ENTRY_PAGE_KEY, entries.page);
				writePref(ENTRY_STRIP_KEY, entries.strip);
				writePref(ENTRY_NAV_KEY, entries.nav);
				writePref(ENTRY_MARK_KEY, entries.mark);
				writePref(ENTRY_VIEW_KEY, entries.view);
				writePref(ENTRY_FLOAT_KEY, entries.float);
				writePref(MARK_RAIL_KEY, markers.rail);
				writePref(MARK_REFS_KEY, markers.refs);
				writePref(REF_MENU_KEY, refMenu);
				writePref(STRIP_ALIGN_KEY, strip.align);
				writePref(STRIP_COUNT_KEY, String(strip.count));
				window.dispatchEvent(new Event("biaoka:settings"));
				window.dispatchEvent(new Event("biaoka:entries"));
			}, [autoParent, entries, markers, refMenu, strip]);

			return h("div", { className: "bk-settings" },
				h("label", { className: "bk-set-row" },
					h("span", null, "标记时自动关联上级卡片", h("span", { className: "bk-hint" }, "这条消息里引用了卡片时，新卡自动挂到那张卡下面")),
					h("input", { type: "checkbox", checked: autoParent, onChange: event => setAutoParent(event.target.checked) }),
				),
				h("details", { className: "bk-fold", open: true },
					h("summary", null,
						h("span", null, "入口与显示"),
						h("span", { className: "bk-foldmeta" }, "5 项"),
					),
					h("div", { className: "bk-foldbody" },
				h("label", { className: "bk-set-row" },
					h("span", null, "会话头部「标卡」页签", h("span", { className: "bk-hint" }, "在「对话 / 轨迹」旁边多一个页签")),
					h("input", { type: "checkbox", checked: entries.view, onChange: event => toggleEntry("view", event.target.checked) }),
				),
				h("label", { className: "bk-set-row" },
					h("span", null, "会话头部书签入口", h("span", { className: "bk-hint" }, "标题栏右侧的书签，打开右栏面板")),
					h("input", { type: "checkbox", checked: entries.header, onChange: event => toggleEntry("header", event.target.checked) }),
				),


				h("label", { className: "bk-set-row" },
					h("span", null, "悬浮标卡条", h("span", { className: "bk-hint" }, "收起时显示为小胶囊")),
					h("input", { type: "checkbox", checked: entries.strip, onChange: event => toggleEntry("strip", event.target.checked) }),
				),
				h("label", { className: "bk-set-row" },
					h("span", null, "左栏「标卡」入口", h("span", { className: "bk-hint" }, "打开整页")),
					h("input", { type: "checkbox", checked: entries.nav, onChange: event => toggleEntry("nav", event.target.checked) }),
				),
				h("label", { className: "bk-set-row" },
					h("span", null, "回复末尾的标卡按钮", h("span", { className: "bk-hint" }, "每条回复动作行里的书签")),
					h("input", { type: "checkbox", checked: entries.mark, onChange: event => toggleEntry("mark", event.target.checked) }),
				),
					),
				),
				h("div", { className: "bk-set-group" }, "输入框"),
				h("label", { className: "bk-set-row" },
					h("span", null, "在 @ 里显示标卡", h("span", { className: "bk-hint" }, "默认关；关掉时详情页、列表和拖进输入框仍会插入蓝色标签")),
					h("input", { type: "checkbox", checked: refMenu, onChange: event => setRefMenu(event.target.checked) }),
				),
				h("div", { className: "bk-set-group" }, "会话区悬浮条"),
				h("div", { className: "bk-set-row" },
					h("span", null, "停靠方向", h("span", { className: "bk-hint" }, "展开后的标卡条停在哪一侧")),
					h(SelectMenu, {
						value: strip.align,
						options: [
							{ value: "left", label: "靠左" },
							{ value: "center", label: "居中" },
							{ value: "right", label: "靠右" },
						],
						onChange: value => {
							// 选对齐方式 = 清掉手动拖出来的自定义水平位置
							try {
								localStorage.removeItem(STRIP_X_KEY);
								localStorage.removeItem(STRIP_PILL_X_KEY);
							} catch { /* ignore */ }
							setStrip(previous => ({ ...previous, align: value }));
						},
						ariaLabel: "悬浮条停靠方向",
						className: "bk-set-select",
						minWidth: 160,
					}),
				),
				h("div", { className: "bk-set-row" },
					h("span", null, "一次显示", h("span", { className: "bk-hint" }, "1–6 张是预设（320–960px）；直接拖左右边框可无级调宽")),
					h(SelectMenu, {
						value: String(strip.count),
						options: [1, 2, 3, 4, 5, 6].map(value => ({ value: String(value), label: `${value} 张` })),
						onChange: value => {
							// 选预设 = 清掉无级宽度
							try { localStorage.removeItem(STRIP_W_KEY); } catch { /* ignore */ }
							setStrip(previous => ({ ...previous, count: Number(value) }));
						},
						ariaLabel: "悬浮条显示数量",
						className: "bk-set-select",
						minWidth: 160,
					}),
				),
				h("div", { className: "bk-set-group" }, "回复上的标记"),
				h("label", { className: "bk-set-row" },
					h("span", null, "已标回复左侧竖条", h("span", { className: "bk-hint" }, "点竖条打开卡片")),
					h("input", { type: "checkbox", checked: markers.rail, onChange: event => toggleMarker("rail", event.target.checked) }),
				),
				h("label", { className: "bk-set-row" },
					h("span", null, "轮次引用标签", h("span", { className: "bk-hint" }, "每条回复下方显示这一轮引用了哪些卡")),
					h("input", { type: "checkbox", checked: markers.refs, onChange: event => toggleMarker("refs", event.target.checked) }),
				),
				h("div", { className: "bk-set-group bk-set-group-inline" },
					h("span", null, "数据与存储"),
					h("span", { className: "bk-foldmeta" }, storage ? `${storage.cards} 张 · ${storage.deleted} 删除 · ${formatBytes(storage.bytes)}` : ""),
				),
						h(TrashFold, { onChanged: () => { try { refreshAllCards(); } catch { /* 首次挂载时可能还没定义 */ } refreshStorage().catch(() => {}); } }),
												h("div", { className: "bk-set-row" },
							h("span", null, "删除后的保留期", h("span", { className: "bk-hint" },
								`只影响回收站；改短会立即清理已过期的已删除卡片。当前：${retentionText(storage?.retentionDays ?? retentionDays)}`)),
							h(SelectMenu, {
								value: String(storage?.retentionDays ?? retentionDays),
								options: [
									{ value: "90", label: "90 天" },
									{ value: "365", label: "1 年" },
									{ value: "1095", label: "3 年" },
									{ value: "0", label: "永久" },
								],
								onChange: changeRetention,
								ariaLabel: "删除后的保留期",
								disabled: storageBusy || Boolean(cleanupAsk),
								className: "bk-set-select",
								minWidth: 150,
							}),
						),
						h("div", { className: "bk-set-row bk-set-stack" },
							h("span", null, "按时间清理", h("span", { className: "bk-hint" }, "永久删除，无法恢复；下拉里写明张数和预计释放空间")),
							h("div", { className: "bk-set-inline" },
								h(SelectMenu, {
									value: cleanupKey,
									options: (storage?.options ?? []).map(option => ({
										value: option.key,
										label: `${option.label} · ${option.count} 张 · 约 ${formatBytes(option.bytes)}`,
									})),
								onChange: value => { setCleanupKey(value); setCleanupAsk(null); },
									ariaLabel: "按时间清理的范围",
								disabled: storageBusy || Boolean(cleanupAsk),
									className: "bk-set-select",
									minWidth: 0,
								}),
								h("button", {
									type: "button",
									className: "bk-btn",
									disabled: storageBusy || Boolean(cleanupAsk) || !(storage?.options ?? []).find(option => option.key === cleanupKey)?.count,
									onClick: () => {
										const option = (storage?.options ?? []).find(item => item.key === cleanupKey);
										if (option) setCleanupAsk(option);
									},
								}, "清理"),
							),
						),
						storageNote ? h("div", { className: "bk-hint", style: { padding: "2px 0 8px" } }, storageNote) : null,
						cleanupAsk ? h("div", { className: "bk-confirm", role: "alertdialog", "aria-label": `清理确认：${cleanupAsk.label}` },
							h("div", { className: "bk-confirm-title" }, `永久清理「${cleanupAsk.label}」的 ${cleanupAsk.count} 张标卡？`),
							h("div", { className: "bk-confirm-body" },
								`预计释放约 ${formatBytes(cleanupAsk.bytes)}。清理后，已发送消息里的引用会变成失效引用，卡片无法恢复。`,
							),
							h("div", { className: "bk-actions" },
								h("button", { type: "button", className: "bk-btn", onClick: () => setCleanupAsk(null) }, "取消"),
								h("button", { type: "button", className: "bk-btn danger-solid", disabled: storageBusy, onClick: runCleanup }, "确认清理"),
							),
						) : null,
						h("div", { className: "bk-set-row" },
							h("span", null, "历史引用补扫", h("span", { className: "bk-hint" },
								backfillState?.at
									? `上次补扫 ${absoluteTime(backfillState.at)} · ${backfillState.hits ?? 0} 次引用`
									: "启动后自动扫描本机已有会话，把发送过的引用补进详情")),
							h("button", { type: "button", className: "bk-btn", disabled: backfillBusy, onClick: runBackfill }, backfillBusy ? "补扫中…" : "立即补扫"),
						),
			);
		}

		function StripSettingsOverlay(props) {
			const { onClose } = props;
			const [blur, setBlur] = useState(() => {
				const value = Number(readPref(STRIP_BLUR_KEY, "10"));
				return Number.isFinite(value) ? Math.max(0, Math.min(24, value)) : 10;
			});
			const [opacity, setOpacity] = useState(() => {
				const value = Number(readPref(STRIP_OPACITY_KEY, "96"));
				return Number.isFinite(value) ? Math.max(30, Math.min(100, value)) : 96;
			});
			const modalRef = useRef(null);
			useFocusTrap(modalRef, onClose);
			useScrollLock();
			const apply = (nextBlur, nextOpacity) => {
				writePref(STRIP_BLUR_KEY, String(nextBlur));
				writePref(STRIP_OPACITY_KEY, String(nextOpacity));
				window.dispatchEvent(new Event("biaoka:settings"));
			};
			return reactDom.createPortal(
				h("div", {
					className: "bk-overlay",
					onMouseDown: event => { if (event.target === event.currentTarget) onClose(); },
				},
					h("div", {
						className: "bk-modal bk-modal-sm",
						ref: modalRef,
						role: "dialog",
						"aria-modal": "true",
						"aria-labelledby": "bk-strip-settings-title",
						tabIndex: -1,
					},
						h("div", { className: "bk-mhead" },
							h("b", { id: "bk-strip-settings-title" }, "标卡条显示"),
							h("button", { type: "button", className: "bk-close", onClick: onClose, title: "关闭", "aria-label": "关闭" }, closeIcon),
						),
						h("div", { className: "bk-settings" },
							h("label", { className: "bk-set-row" },
								h("span", null, "玻璃模糊", h("span", { className: "bk-hint" }, "背景 blur，0–24px")),
								h("input", {
									type: "range",
									min: 0,
									max: 24,
									step: 1,
									value: blur,
									onChange: event => { const value = Number(event.target.value); setBlur(value); apply(value, opacity); },
								}),
								h("span", { className: "bk-set-val" }, `${blur}px`),
							),
							h("label", { className: "bk-set-row" },
								h("span", null, "不透明度", h("span", { className: "bk-hint" }, "背景透明度，30%–100%")),
								h("input", {
									type: "range",
									min: 30,
									max: 100,
									step: 1,
									value: opacity,
									onChange: event => { const value = Number(event.target.value); setOpacity(value); apply(blur, value); },
								}),
								h("span", { className: "bk-set-val" }, `${opacity}%`),
							),
						),
						h("div", { className: "bk-settings-foot" },
							h("button", { type: "button", className: "bk-btn primary", onClick: onClose }, "完成"),
						),
					),
				),
				document.body,
			);
		}

		function SettingsOverlay(props) {
			const { onClose } = props;
			const modalRef = useRef(null);
			useFocusTrap(modalRef, onClose);
			useScrollLock();
			return reactDom.createPortal(
				h("div", {
					className: "bk-overlay",
					onMouseDown: event => { if (event.target === event.currentTarget) onClose(); },
				},
					h("div", {
						className: "bk-modal bk-modal-settings",
						ref: modalRef,
						role: "dialog",
						"aria-modal": "true",
						"aria-labelledby": "bk-settings-title",
						tabIndex: -1,
					},
						h("div", { className: "bk-mhead" },
							h("b", { id: "bk-settings-title" }, "标卡 · 设置"),
							h("span", { className: "bk-mheadsub" }, "只影响标卡的入口与显示，不会修改对话内容"),
							h("button", { type: "button", className: "bk-close", onClick: onClose, title: "关闭 (Esc)", "aria-label": "关闭" }, closeIcon),
						),
						h(SettingsSection),
						h("div", { className: "bk-settings-foot" },
							h("button", { type: "button", className: "bk-btn primary", onClick: onClose }, "完成"),
						),
					),
				),
				document.body,
			);
		}

		function SettingsButton() {
			const [open, setOpen] = useState(false);
			return h(react.Fragment, null,
				h("button", { type: "button", className: "bk-icon", title: "设置", "aria-label": "设置", "aria-haspopup": "dialog", onClick: () => setOpen(true) }, icoGear),
				open ? h(SettingsOverlay, { onClose: () => setOpen(false) }) : null,
			);
		}

		/* --------------------------------------------------------------- rule */

		const anchorRule = {
			id: "anchor",
			order: 20,
			match(text, from) {
				const pattern = new RegExp(TOKEN_RE.source, "g");
				pattern.lastIndex = from;
				const match = pattern.exec(text);
				if (match === null) return undefined;
				const id = match[2] ?? match[1];
				return {
					id: "anchor",
					start: match.index,
					end: match.index + match[0].length,
					data: {
						anchorId: id,
						kind: String(id).startsWith("m_") ? "message" : "card",
						title: match[1] || "",
					},
				};
			},
		};

		/* -------------------------------------------------------------- apply */

		function apply(ctx) {
			try {
			injectCss();
			// 2.0 一次性迁移：入口收敛，重复入口与悬浮条默认关掉；设置里还能开回来
			ctx.effect(() => {
				if (readPref("biaoka.migrate.v2", "") === "1") return;
				writePref("biaoka.migrate.v2", "1");
				writePref(ENTRY_PAGE_KEY, "false");
				writePref(ENTRY_FLOAT_KEY, "false");
				writePref(ENTRY_STRIP_KEY, "false");
				// 老版本把条子/胶囊的默认位算成 0，落在正文左上；这一批 0 值清掉，让新的默认位置生效
				for (const key of [STRIP_X_KEY, STRIP_Y_KEY, STRIP_PILL_X_KEY, STRIP_PILL_Y_KEY]) {
					const raw = readPref(key, "");
					if (raw !== "" && Number(raw) === 0) {
						try { localStorage.removeItem(key); } catch { /* ignore */ }
					}
				}
				window.dispatchEvent(new Event("biaoka:settings"));
				setTimeout(() => toast("标卡已收成 3 个入口；悬浮条默认收起，可在设置里开回来"), 900);
			}, "dsh-biaoka: migrate v2");
			pluginCtx = ctx;

			// 宿主的引用源注册表：默认只挂一个没有候选的 / 源（提供 codec）；
			// 设置里打开「在 @ 里显示标卡」后才移到 @ 并给出候选。
			ctx.inject(["inputTriggers"], child => {
				inputTriggersService = child.inputTriggers;
				child.effect(() => {
					syncRefSource();
					try {
						messageRefSourceDispose = inputTriggersService.registerSource(makeMessageRefSource());
						referenceCodecReady = true;
					} catch (error) {
						console.warn("[biaoka] message ref source failed:", error);
					}
					const onSettings = () => syncRefSource();
					window.addEventListener("biaoka:settings", onSettings);
					return () => {
						window.removeEventListener("biaoka:settings", onSettings);
						inputTriggersService = null;
						try { refSourceDispose?.(); } catch { /* already gone */ }
						try { messageRefSourceDispose?.(); } catch { /* already gone */ }
						refSourceDispose = null;
						messageRefSourceDispose = null;
						refSourceTrigger = null;
						referenceCodecReady = false;
					};
				}, "dsh-biaoka: reference source");
			});

			// 输入框 chip 的详情宿主：独立挂在 body 上，入口开关/条子都不影响
			ctx.effect(() => {
				const host = document.createElement("div");
				host.id = "dsh-biaoka-global-overlay";
				document.body.appendChild(host);
				const root = reactDom.createRoot(host);
				root.render(h(GlobalCardOverlay));
				return () => {
					root.unmount();
					host.remove();
				};
			}, "dsh-biaoka: global card overlay");

			// 旧版本用的宿主浮窗已不再使用；启动时清掉，避免和插件自己的独立窗口重复
			ctx.effect(() => {
				const timer = setTimeout(() => closeExtraFloatPanes(null), 900);
				return () => clearTimeout(timer);
			}, "dsh-biaoka: clean legacy float panes");

			// 把标卡拖到输入框：拦下 drop，用宿主的 composer API 插入记号
			ctx.effect(() => {
				document.addEventListener("paste", onPasteTokens, true);
				return () => document.removeEventListener("paste", onPasteTokens, true);
			}, "dsh-biaoka: paste reference tokens");

			ctx.effect(() => {
				if (!channel) return undefined;
				const onMessage = event => {
					const sid = event.data?.sessionId;
					if (sid && cache.has(sid)) load(sid).catch(() => {});
					if (overview.loaded) loadOverview().catch(() => {});
				};
				channel.addEventListener("message", onMessage);
				return () => channel.removeEventListener("message", onMessage);
			}, "dsh-biaoka: cross-window sync");

			ctx.effect(() => {
				const onDrop = event => {
					const anchorId = event.dataTransfer?.getData("application/x-biaoka-anchor");
					if (!anchorId) return;
					event.preventDefault();
					event.stopPropagation();
					const token = event.dataTransfer?.getData("application/x-biaoka-token") || "";
					if (quoteToComposer(anchorId, token)) {
						toast("已插入引用");
						return;
					}
					navigator.clipboard.writeText(token || `[[${anchorId}]] `).then(
						() => toast("输入框不在这里，已复制记号", "error"),
						() => toast("插入失败，请手动输入引用记号", "error"),
					);
				};
				document.addEventListener("drop", onDrop, true);
				return () => document.removeEventListener("drop", onDrop, true);
			}, "dsh-biaoka: drop to quote");

			ctx.effect(() => ctx.sidebarRightTabs.register({
				id: TAB_ID,
				kind: TAB_KIND,
				title: () => "标卡",
				guide: [{ id: "panel", order: 9, title: () => "标卡", description: () => "把对话标成卡片" }],
			}), "dsh-biaoka: tab type");

			ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
				name: "sidebar.right.pane.tab",
				key: TAB_ID,
			}, Panel)), "dsh-biaoka: panel");

			ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab.title", () => ctx.slots.register({
				name: "sidebar.right.pane.tab.title",
				key: TAB_ID,
			}, TabTitle)), "dsh-biaoka: tab title");

			ctx.effect(() => ctx.slots.inject("conversation.chat.assistant-actions", () => ctx.slots.register({
				name: "conversation.chat.assistant-actions",
				id: "dsh-biaoka-mark",
				order: 100,
				label: "标卡",
			}, MarkReplyAction)), "dsh-biaoka: assistant action");

			ctx.effect(() => ctx.slots.inject("main", () => ctx.slots.register({
				name: "main",
				key: "biaoka",
			}, BiaokaPage)), "dsh-biaoka: page");

			// 图标行是按注册项画整行的：关掉开关必须注销 entry，组件返回 null 只会留个空图标
			let navEntryDisposer = null;
			const syncNavEntry = () => {
				const want = entryEnabled(ENTRY_NAV_KEY);
				if (want && navEntryDisposer === null) {
					navEntryDisposer = ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
						name: "sidebar.panellist",
						id: "biaoka",
						order: 20,
						label: () => "标卡",
					}, BiaokaNavIcon));
				} else if (!want && navEntryDisposer !== null) {
					navEntryDisposer();
					navEntryDisposer = null;
				}
			};
			syncNavEntry();
			ctx.effect(() => {
				window.addEventListener("biaoka:settings", syncNavEntry);
				return () => {
					window.removeEventListener("biaoka:settings", syncNavEntry);
					if (navEntryDisposer !== null) {
						navEntryDisposer();
						navEntryDisposer = null;
					}
				};
			}, "dsh-biaoka: nav entry toggle");

			// 会话头部「标卡」页签：注册成宿主原生 view，和 对话 / 轨迹 同一行；
			// 激活时只收起输入框，会话头、左栏和右栏都保留，不脱离会话。
			let viewEntryDisposer = null;
			const syncViewEntry = () => {
				const want = entryEnabled(ENTRY_VIEW_KEY);
				if (want && viewEntryDisposer === null) {
					viewEntryDisposer = ctx.slots.inject("conversation.view", () => ctx.slots.register({
						name: "conversation.view",
						id: "biaoka",
						order: 15,
						label: () => "标卡",
					}, BiaokaView));
				} else if (!want && viewEntryDisposer !== null) {
					viewEntryDisposer();
					viewEntryDisposer = null;
				}
			};
			syncViewEntry();
			ctx.effect(() => {
				window.addEventListener("biaoka:settings", syncViewEntry);
				return () => {
					window.removeEventListener("biaoka:settings", syncViewEntry);
					if (viewEntryDisposer !== null) { viewEntryDisposer(); viewEntryDisposer = null; }
				};
			}, "dsh-biaoka: view tab toggle");


			// 每轮尾部：已标回复的竖条 + 这一轮引用过的卡片
			// 窗口回到前台时重读一遍：卡片可能被别的窗口或脚本改过
			ctx.effect(() => {
				const refreshAll = () => {
					for (const sessionId of cache.keys()) load(sessionId).catch(() => {});
					if (overview.loaded) loadOverview().catch(() => {});
				};
				const onVisible = () => { if (!document.hidden) refreshAll(); };
				// 宿主启动后会自动补扫历史引用；补扫完成后刷新一次列表计数
				const afterBackfill = setTimeout(refreshAll, 15000);
				window.addEventListener("focus", refreshAll);
				document.addEventListener("visibilitychange", onVisible);
				return () => {
					window.removeEventListener("focus", refreshAll);
					document.removeEventListener("visibilitychange", onVisible);
					clearTimeout(afterBackfill);
				};
			}, "dsh-biaoka: refresh on focus");

			ctx.effect(() => ctx.slots.inject("conversation.chat.turnTail", () => ctx.slots.register({
				name: "conversation.chat.turnTail",
				id: "dsh-biaoka-turn",
				order: 60,
				label: "标卡",
			}, TurnTailContribution)), "dsh-biaoka: turn tail");

			// 「费用明细」旁边：独立窗口入口（图标与右侧栏那个不同）
			ctx.effect(() => ctx.slots.inject("conversation.session.header.actions", () => ctx.slots.register({
				name: "conversation.session.header.actions",
				id: "dsh-biaoka-float-entry",
				order: 40,
				label: "标卡·独立窗口",
			}, FloatWindowEntry)), "dsh-biaoka: float entry");

			// 会话头部右侧工具区：书签打开右栏面板，附带会话区小胶回
			ctx.effect(() => ctx.slots.inject("conversation.session.header.utilities", () => ctx.slots.register({
				name: "conversation.session.header.utilities",
				id: "dsh-biaoka-entry",
				order: 40,
				label: "标卡",
			}, SessionHeaderSlot)), "dsh-biaoka: header entry");

			ctx.effect(() => ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: "dsh-biaoka",
				order: 80,
				label: () => "标卡",
			}, SettingsSection)), "dsh-biaoka: settings");

			ctx.effect(() => ctx.uiConversation.userText.register(anchorRule), "dsh-biaoka: user text rule");

			ctx.effect(() => ctx.slots.inject("conversation.user.text.node", () => ctx.slots.register({
				name: "conversation.user.text.node",
				key: "anchor",
			}, AnchorChip)), "dsh-biaoka: chip");
			} catch (error) {
				console.error("[biaoka] apply failed: " + String(error?.stack || error));
				throw error;
			}
		}

		exports.apply = apply;
		exports.inject = ["slots", "uiConversation", "sidebarRightTabs", "sidebarRight"];
		return module.exports;
	},
});
