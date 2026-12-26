class Nhentai extends ComicSource {
    // Note: The fields which are marked as [Optional] should be removed if not used

    // name of the source
    name = "nhentai"

    // unique id of the source
    key = "nhentai"

    version = "1.2.3"

    minAppVersion = "1.0.0"

    // update url
    url = "https://raw.githubusercontent.com/JesseSenior/venera-configs/main/nhentai.js"

    baseUrl = "https://nhentai.net"
    apiBaseUrl = "https://nhentai.net/api/v2"
    imageServer = "https://i3.nhentai.net"
    thumbServer = "https://t3.nhentai.net"
    apiUserAgent = "Venera/1.0 (+https://github.com/venera-app/venera)"
    tagIdCache = {};

    settings = {
        imageQuality: {
            title: "Image quality",
            type: "select",
            options: [
                {value: "original"},
                {value: "low"},
            ],
            default: "original",
        },
        apiKey: {
            title: "API Key (Optional)",
            type: "input",
            default: "",
        },
    }

    // [Optional] account related
    account = {
        loginWithWebview: {
            url: "https://nhentai.net/login",
            checkStatus: (url, title) => {
                return title === "nhentai: hentai doujinshi and manga"
            },
            onLoginSuccess: async () => {
                await this.persistAuthFromCookies()
            },
        },

        /**
         * logout function, clear account related data
         */
        logout: () => {
            Network.deleteCookies('https://nhentai.net')
            this.deleteData("accessToken")
        },

        // {string?} - register url
        registerWebsite: "https://nhentai.net/register/"
    }

    /**
     * parse comic from html element
     * @param element {HtmlElement}
     * @returns {Comic}
     */
    parseComic(element) {
        let imgEl = element.querySelector("a > img");
        let img = imgEl?.attributes?.["data-src"] || imgEl?.attributes?.["src"] || "";
        let name = element.querySelector("div.caption")?.text || "";
        const regex = /\d+/g;
        let href = element.querySelector("a")?.attributes?.["href"] || "";
        let idMatch = href.match(regex);
        let id = idMatch ? idMatch.join('') : "";
        let lang = "Unknown";
        let tags = element.attributes?.["class"];
        if (tags.includes("lang-gb")) {
            lang = "English";
        } else if (tags.includes("lang-jp")) {
            lang = "日本語";
        } else if (tags.includes("lang-cn")) {
            lang = "中文";
        }
        const tagsRes = tags.split(" ").map(t => this.tagNames[t.replace(/^tag-/, "")]).filter(Boolean)
        return new Comic({
            id: id,
            title: name,
            subtitle: "",
            cover: this.toAbsoluteMediaUrl(img, true),
            tags: tagsRes,
            description: id,
            language: lang
        })
    }

    normalizeComicId(id) {
        id = String(id || "");
        if (id.startsWith("nhentai")) {
            return id.replace("nhentai", "")
        }
        if (id.startsWith("nh")) {
            return id.replace("nh", "")
        }
        return id
    }

    _fixAndWrap(url) {
        if (!url) return { url: "" }

        url = url.replace(/(\.(jpg|png|webp|gif))+/g, (m) => {
            return m.match(/\.(jpg|png|webp|gif)/g)[0]
        })

        if (url.includes("/cover.")) {
            url = url.replace(/https?:\/\/[it]\d\.nhentai\.net/, "https://t3.nhentai.net")
        }

        if (url.startsWith("//")) {
            url = "https:" + url
        }

        if (!url.startsWith("http")) {
            url = "https://" + url.replace(/^\/+/, "")
        }

        return {
            url,
            headers: {
                "Referer": "https://nhentai.net/",
                "User-Agent": "Mozilla/5.0"
            }
        }
    }

    toAbsoluteMediaUrl(path, isThumb = false) {
        if (!path) {
            return path
        }
        if (path.startsWith("http")) {
            return path
        }
        if (path.startsWith("//")) {
            return "https:" + path
        }
        if (path.startsWith("/")) {
            path = path.slice(1)
        }
        if (path.includes("cover") || path.includes("thumb")) {
            isThumb = true
        }

        return `${isThumb ? this.thumbServer : this.imageServer}/${path}`
    }

    parseComicFromApi(item) {
        let lang = "Unknown";
        let tagIds = item.tag_ids || [];
        const tagsRes = item.tags?.length
            ? item.tags.map(tag => this.rememberTag(tag)).filter(Boolean)
            : tagIds.map(id => this.tagNames[id]).filter(Boolean)
        const language = tagIds.map(id => this.languages[id]).find(Boolean)
        if (language) lang = language

        return new Comic({
            id: String(item.id),
            title: item.english_title || item.japanese_title || String(item.id),
            subtitle: "",
            cover: this.toAbsoluteMediaUrl(item.thumbnail, true),
            tags: tagsRes,
            description: String(item.id),
            language: lang,
            maxPage: item.num_pages || 0
        })
    }

    parseComicListFromApi(data) {
        return {
            comics: (data.result || []).map(e => this.parseComicFromApi(e)),
            maxPage: data.num_pages || 1
        }
    }

    async loadApiGalleries(url) {
        let res = await Network.get(url, this.getApiBaseHeaders());

        if (res.status !== 200) {
            throw "Invalid Status Code: " + res.status
        }
        return this.parseComicListFromApi(JSON.parse(res.body));
    }

    async loadTagCategory(tagId, page = 1, sort = "") {
        let url =
            `${this.apiBaseUrl}/galleries/tagged?tag_id=${tagId}&page=${page}&sort=${sort}`;
        return await this.loadApiGalleries(url);
    }

    formatTimestamp(timestampSec) {
        let time = new Date(Number(timestampSec) * 1000)
        if (Number.isNaN(time.getTime())) {
            return ""
        }
        const year = time.getFullYear()
        const month = time.getMonth() + 1
        const day = time.getDate()
        const hour = time.getHours()
        const minute = time.getMinutes()
        return `${year}-${month}-${day} ${hour}:${minute}`
    }

    tagNamespace(tagType) {
        switch ((tagType || "").toLowerCase()) {
            case "language": return "Languages"
            case "artist": return "Artists"
            case "character": return "Characters"
            case "group": return "Groups"
            case "parody": return "Parodies"
            case "category": return "Categories"
            case "tag": return "Tags"
            default:
                if (!tagType) return "Tags"
                return tagType.charAt(0).toUpperCase() + tagType.slice(1)
        }
    }

    findCookieValue(cookies, name) {
        if (!Array.isArray(cookies)) {
            return ""
        }
        let cookie = cookies.find((item) => item?.name === name)
        return typeof cookie?.value === "string" ? cookie.value : ""
    }

    getApiBaseHeaders() {
        return {
            "User-Agent": this.apiUserAgent,
            "Accept": "application/json",
        }
    }

    getApiKey() {
        return (this.loadSetting("apiKey") || "").trim()
    }

    findAccessToken(cookies) {
        if (!Array.isArray(cookies)) {
            return ""
        }
        let preferredNames = [
            "access_token",
            "__Secure-access_token",
            "__Host-access_token",
        ]
        for (let name of preferredNames) {
            let value = this.findCookieValue(cookies, name)
            if (value) {
                return value
            }
        }
        let fallback = cookies.find((item) => {
            return typeof item?.name === "string"
                && item.name.toLowerCase().includes("token")
                && typeof item?.value === "string"
                && item.value.length > 0
        })
        return fallback?.value || ""
    }

    async persistAuthFromCookies() {
        let cookies = await Network.getCookies(this.baseUrl)
        let accessToken = this.findAccessToken(cookies)
        if (accessToken) {
            this.saveData("accessToken", accessToken)
        }
        return accessToken
    }

    async getAuthHeaders(forceRefresh = false) {
        let headers = this.getApiBaseHeaders()
        let apiKey = this.getApiKey()
        if (apiKey) {
            headers["Authorization"] = `Key ${apiKey}`
            return headers
        }
        let cookieToken = await this.persistAuthFromCookies()
        let accessToken = forceRefresh ? cookieToken : (this.loadData("accessToken") || cookieToken)
        if (accessToken) {
            headers["Authorization"] = `User ${accessToken}`
        }
        return headers
    }

    parseApiError(res) {
        try {
            let body = JSON.parse(res.body || "{}")
            if (typeof body?.error === "string" && body.error.length > 0) {
                return body.error
            }
            if (typeof body?.detail === "string" && body.detail.length > 0) {
                return body.detail
            }
        } catch (e) {
            // pass
        }
        return ""
    }

    buildApiError(res, fallbackMessage) {
        if (res.status === 401) {
            return "Authentication required. Please login again or provide API Key in source settings."
        }
        if (res.status === 429) {
            return "Rate limited by nhentai API. Please wait a minute and retry."
        }
        let detail = this.parseApiError(res)
        if (detail) {
            return `${fallbackMessage}: ${detail} (HTTP ${res.status})`
        }
        return `${fallbackMessage} (HTTP ${res.status})`
    }

    async sendAuthRequest(method, url, data = null) {
        let request = async (headers) => {
            switch (method) {
                case "GET":
                    return Network.get(url, headers)
                case "POST":
                    return Network.post(url, headers, data)
                case "PUT":
                    return Network.put(url, headers, data)
                case "DELETE":
                    return Network.delete(url, headers)
                case "PATCH":
                    return Network.patch(url, headers, data)
                default:
                    throw `Unsupported method: ${method}`
            }
        }

        let initialHeaders = await this.getAuthHeaders(false)
        let initialAuth = initialHeaders["Authorization"] || ""
        let res = await request(initialHeaders)
        if (res.status !== 401 || this.getApiKey()) {
            return res
        }

        let refreshedHeaders = await this.getAuthHeaders(true)
        let refreshedAuth = refreshedHeaders["Authorization"] || ""
        if (refreshedAuth && refreshedAuth !== initialAuth) {
            res = await request(refreshedHeaders)
            if (res.status !== 401) {
                return res
            }
        }

        this.deleteData("accessToken")
        if (initialAuth) {
            let noAuthHeaders = this.getApiBaseHeaders()
            res = await request(noAuthHeaders)
        }
        return res
    }

    async parseComicList(html, type='search') {
        let document = new HtmlDocument(html)
        let comicElements = document.querySelectorAll("div.gallery")

        let numbers = '0'
        let total = comicElements.length;
        let maxPageFromApi = null;

        switch(type) {
            case 'search':
                let h1 = document.querySelector("div#content > h1")?.text || ""
                numbers = h1.match(/\d+/g)

                if(numbers) {
                    total = parseInt(numbers.join(''))
                }
            break;
            default:
                let tagEl = document.querySelector("div#content > h1 > a");
                let classAttr = tagEl?.attributes?.["class"];
                let tagId = classAttr?.match(/tag-(\d+)/)?.[1];
                if (!tagId) {
                    let h1 = document.querySelector("div#content > h1")?.text || ""
                    numbers = h1.match(/\d+/g)
                    if(numbers) {
                        total = parseInt(numbers.join(''))
                    }
                    break;
                }

                // Prefer v2 API to get accurate pagination for tag pages.
                let res = await Network.get(`${this.apiBaseUrl}/galleries/tagged?tag_id=${tagId}`, this.getApiBaseHeaders())
                if(res.status !== 200) {
                    let h1 = document.querySelector("div#content > h1")?.text || ""
                    numbers = h1.match(/\d+/g)

                    if(numbers) {
                        total = parseInt(numbers.join(''))
                    }
                } else {
                    let resBody = JSON.parse(res.body);
                    if (resBody?.num_pages != null) {
                        maxPageFromApi = resBody.num_pages;
                    }
                    if (resBody?.total != null) {
                        total = resBody.total;
                    }
                }
        }

        return {
            comics: comicElements.map(e => this.parseComic(e)),
            maxPage: maxPageFromApi || Math.ceil(total / 25)
        }
    }

    // explore page list
    explore = [
        {
            // title of the page.
            // title is used to identify the page, it should be unique
            title: "nhentai",

            /// multiPartPage or multiPageComicList or mixed
            type: "mixed",

            /**
             * load function
             * @param page {number | null} - page number, null for `singlePageWithMultiPart` type
             * @returns {{}}
             */
            load: async (page) => {
                let currentPage = page || 1;
                let data = [];

                if (currentPage === 1) {
                    let popular;
                    if (this.popularCache) {
                        popular = this.popularCache;
                    } else {
                        let res = await Network.get(
                            `${this.apiBaseUrl}/galleries/popular`,
                            this.getApiBaseHeaders()
                        );
                        if (res.status !== 200) {
                            throw "Invalid Status Code: " + res.status;
                        }
                        popular = JSON.parse(res.body);
                        this.popularCache = popular;
                    }
                    data.push({
                        title: "Popular Now",
                        comics: popular.map(e => this.parseComicFromApi(e))
                    });
                }

                let latest = await this.loadApiGalleries(
                    `${this.apiBaseUrl}/galleries?page=${currentPage}`
                );

                if (currentPage === 1) {
                        data.push({
                            title: "New Uploads",
                            comics: latest.comics
                        });
                } else {
                        data.push(latest.comics);
                }

                return {
                    data,
                    maxPage: latest.maxPage
                };
            }
        }
    ]

    // [Optional] translations for the strings in this config
    translation = {
        'zh_CN': {
            "Image quality": "图片质量",
            'Tags': '标签',
            'Language': '语言',
            'Recent': '最近',
            'Popular Today': '今日热门',
            'Popular Week': '本周热门',
            'Popular Month': '本月热门',
            'Popular All': '热门',
            'sort': '排序',
            "Languages": "语言",
            "Artists": "画师",
            "Characters": "角色",
            "Groups": "社团",
            "Parodies": "原作",
            "Categories": "分类",
            "chinese": "中文",
            "japanese": "日文",
            "english": "英文",
            "Tags updated. Reopen categories.": "标签已更新，请重新打开分类页。",
        },
        'zh_TW': {
            "Image quality": "圖片質量",
            'Tags': '標籤',
            'Language': '語言',
            'Recent': '最近',
            'Popular Today': '今日熱門',
            'Popular Week': '本週熱門',
            'Popular Month': '本月熱門',
            'Popular All': '熱門',
            'sort': '排序',
            "Languages": "語言",
            "Artists": "畫師",
            "Characters": "角色",
            "Groups": "社團",
            "Parodies": "原作",
            "Categories": "分類",
            "chinese": "中文",
            "japanese": "日文",
            "english": "英文",
            "Tags updated. Reopen categories.": "標籤已更新，請重新開啟分類頁。",
        },
        'en': {}
    }
    tagNames = {}
    languages = {}
    groups = [
        ["language", "Languages", 0],
        ["tag", "Tags", 24],
        ["parody", "Parodies", 12],
        ["character", "Characters", 12],
        ["artist", "Artists", 12],
        ["group", "Groups", 12],
    ]

    rememberTag(tag) {
        const {id, name, type, slug} = tag
        this.tagNames[id] = name
        this.tagIdCache[type + ":" + (slug || name.toLowerCase().replace(/[ .]/g, "-"))] = id
        if (type === "language") {
            this.languages[id] = {english: "English", japanese: "日本語", chinese: "中文"}[name]
        }
        return name
    }

    init() {
        if (this.catalog) return
        this.labels = this.loadData("tagLabels")
        this.catalog = this.loadData("tagCatalog") || {}
        delete this.catalog.category
        for (const group of Object.values(this.catalog)) {
            for (const tag of group.tags) this.rememberTag(tag)
        }
        return this.refreshCatalog()
    }

    async refreshCatalog() {
        if (this.refreshing || Date.now() < this.nextCheck) return
        this.refreshing = true
        const day = 86400000
        this.nextCheck = Date.now() + 300000
        try {
            const stale = this.groups.filter(([type]) => !(this.catalog[type]?.updated + day > Date.now()))
            const fetchGroup = async ([type]) => {
                try {
                    const url = this.apiBaseUrl + "/tags/" + type + "?per_page=100&sort=popular"
                    const res = await Network.get(url, this.getApiBaseHeaders())
                    if (res.status !== 200) return
                    const tags = JSON.parse(res.body).result
                        .filter(t => t.type === type && t.id && t.name)
                        .map(({id, name, slug}) => ({id, name, slug, type}))
                    if (!tags.length) return
                    this.catalog[type] = {updated: Date.now(), tags}
                    for (const tag of tags) this.rememberTag(tag)
                } catch {
                    // A failed group must not discard other groups or older data.
                }
            }
            for (let i = 0; i < stale.length; i += 3) {
                await Promise.all(stale.slice(i, i + 3).map(fetchGroup))
            }
            if (stale.length && Object.keys(this.catalog).length) this.saveData("tagCatalog", this.catalog)
            if (!APP.locale.startsWith("zh")) return
            const file = APP.locale === "zh_TW" ? "tags_tw.json" : "tags.json"
            if (this.labels?.file === file && this.labels.updated + 7 * day > Date.now()) return
            const res = await Network.get("https://raw.githubusercontent.com/Kyosee/VeneraX/master/assets/" + file, {})
            if (res.status !== 200) return
            const db = JSON.parse(res.body)
            if (!db.rows || !db.language) return
            const names = {}
            for (const {tags} of Object.values(this.catalog)) {
                for (const {id, type, name} of tags) {
                    const fields = type === "tag" ? ["female", "male", "mixed", "other"] : [type]
                    for (const field of fields) {
                        const text = db[field]?.[name.toLowerCase()]
                        if (typeof text !== "string" || !text) continue
                        names[id] = text
                        break
                    }
                }
            }
            if (Object.keys(names).length) {
                this.labels = {file, names, updated: Date.now()}
                this.saveData("tagLabels", this.labels)
            }
        } catch {
            // Use cached translations or the original names.
        } finally {
            this.refreshing = false
            this.saveRandomPools()
            if (this.waitingForTags && Object.keys(this.catalog).length) {
                this.waitingForTags = false
                UI.showMessage(this.translate("Tags updated. Reopen categories."))
            }
        }
    }

    // VeneraX parses random groups before loadData is available. The local
    // cookie jar is synchronous. This reserved host is never requested.
    poolUrl = "https://nhentai-categories.invalid/"

    readRandomPools() {
        try {
            const entry = Network.getCookies(this.poolUrl).find(c => c.name === "pools")
            if (entry) return JSON.parse(decodeURIComponent(entry.value))
        } catch {
            // A cold or unavailable cache uses dynamic groups until the next reload.
        }
        return {}
    }

    saveRandomPools() {
        const pools = {}
        for (const [type, , limit] of this.groups) {
            if (!limit || !this.catalog[type]?.tags.length) continue
            pools[type] = this.catalog[type].tags.map(({id, name}) =>
                [id, name, this.labels?.names[id]])
        }
        if (!Object.keys(pools).length) return
        const value = encodeURIComponent(JSON.stringify({file: this.labels?.file, pools}))
        Network.setCookies(this.poolUrl, [{name: "pools", value}])
    }

    categoryItem(id, label) {
        return {label, target: {page: "category", attributes: {category: label, param: String(id)}}}
    }

    categoryItems(type, limit) {
        if (!this.catalog) this.init()
        else this.refreshCatalog()
        let tags = [...(this.catalog[type]?.tags || [])]
        if (!tags.length && this.refreshing) this.waitingForTags = true
        if (type === "language") {
            tags = ["chinese", "japanese", "english"].map(language =>
                tags.find(tag => tag.name.toLowerCase() === language)
            ).filter(Boolean)
        } else this.shuffle(tags)
        const names = APP.locale.startsWith("zh") ? this.labels?.names : null
        return tags.slice(0, limit || tags.length).map(({id, name}) => {
            const label = type === "language" ? this.translate(name.toLowerCase()) : names?.[id] || name
            return this.categoryItem(id, label)
        })
    }

    shuffle(tags) {
        for (let i = tags.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1))
            ;[tags[i], tags[j]] = [tags[j], tags[i]]
        }
    }

    get category() {
        const {file, pools} = this.readRandomPools()
        const localized = APP.locale.startsWith("zh") &&
            file === (APP.locale === "zh_TW" ? "tags_tw.json" : "tags.json")
        const parts = this.groups.map(([type, title, limit]) => {
            const name = this.translate(title)
            const tags = pools?.[type]
            if (!limit || !tags?.length) {
                return {name, type: "dynamic", loader: () => this.categoryItems(type, limit)}
            }
            const categories = tags.map(([id, raw, label]) =>
                this.categoryItem(id, localized && label || raw))
            // The native refresh button samples a contiguous range.
            this.shuffle(categories)
            return {name, type: "random", randomNumber: limit, categories}
        })
        return {title: "nhentai", parts, enableRankingPage: true}
    }

    sortMap = {
        date: "date",
        today: "popular-today",
        week: "popular-week",
        month: "popular-month",
        popular: "popular"
    }

    /// category comic loading related
    categoryComics = {

        ranking: {
            options: [
                "date-Recent",
                "today-Popular Today",
                "week-Popular Week",
                "month-Popular Month",
                "popular-Popular All",
            ],
            load: async (option, page) => {
                let sort = this.sortMap[option] || "date";

                let res = await this.sendAuthRequest(
                    "GET",
                    `${this.apiBaseUrl}/search?query=*&sort=${sort}&page=${page || 1}`
                );
                if(res.status !== 200){
                    throw "Invalid Status Code: " + res.status;
                }
                let data = JSON.parse(res.body);
                return {
                    comics: (data.result || [])
                        .map(e => this.parseComicFromApi(e)),
                    maxPage: data.num_pages || 1
                };
            },
        },

        /**
         * load comics of a category
         * @param category {string} - category name
         * @param param {string?} - category param
         * @param options {string[]} - options from optionList
         * @param page {number} - page number
         * @returns {Promise<{comics: Comic[], maxPage: number}>}
         */
        load: async (category, param, options, page) => {
            if(param) {
                switch (param.toLowerCase()) {
                    case 'tags': param = 'tag'; break;
                    case 'languages': param = 'language'; break;
                    case 'artists': param = 'artist'; break;
                    case 'characters': param = 'character'; break;
                    case 'parodies': param = 'parody'; break;
                    case 'groups': param = 'group'; break;
                    case 'categories': param = 'category'; break;
                }
            }

            category = category
                .replaceAll(" ", "-")
                .replaceAll(".", "-");
            category = category.toLowerCase();

            let sort = (options?.[0] || "date")
                .split("-")[0]
                .replace("/", "")
                .replace("@", "-");
            if(!sort){
                sort = "date";
            }
            const tagId = /^\d+$/.test(param) ? param : this.tagIdCache[param + ":" + category]
            if (tagId) return this.loadTagCategory(tagId, page || 1, sort)

            let url =
            `${this.baseUrl}/${param}/${encodeURIComponent(category)}?page=${page}`;
            let res = await Network.get(url,{});
            return this.parseComicList(
                res.body,
                "category"
            );
        },
        // provide options for category comic loading
        optionList: [
            {
                // For a single option, use `-` to separate the value and text, left for value, right for text
                options: [
                    "/-Recent",
                    "/popular@today-Popular Today",
                    "/popular@week-Popular Week",
                    "/popular@month-Popular Month",
                    "/popular-Popular All",
                ],
            }
        ],
    }

    /// search related
    formatSearchTag(namespace, tag) {
        let type = namespace.toLowerCase()
        let value = tag.replace(/\$$/, "")
        const name = value.toLowerCase()
        if (["female", "male", "mixed", "other"].includes(type)) {
            type = "tag"
        } else if (type === "reclass") {
            type = ["doujinshi", "manga", "misc"].includes(name) ? "category" : ""
        } else if (type === "cosplayer") {
            type = ""
        } else if (type === "language") {
            if (name === "speechless") value = "textless"
            if (["rewrite", "text cleaned"].includes(name)) type = ""
        }
        if (/\s/.test(value)) value = '"' + value + '"'
        return type ? type + ":" + value : value
    }

    normalizeSearchQuery(keyword) {
        // Consume standalone quoted phrases intact, including namespace-like text.
        const token = /(^|\s)(-?)(?:(female|male|mixed|other|artist|group|parody|character|language|reclass|cosplayer|tag|category):)?(?:"([^"]*)"|'([^']*)'|([^\s'"][^\s]*))(\$?)(?=\s|$)/gi
        return keyword.replace(token, (match, space, minus, type, double, single, word) => {
            if (!type) return match
            return space + minus + this.formatSearchTag(type, double ?? single ?? word)
        })
    }

    searchStates = new Map()

    async fetchSearchPage(keyword, sort, page) {
        keyword = this.normalizeSearchQuery(keyword)
        const url = `${this.apiBaseUrl}/search?query=${encodeURIComponent(keyword)}&page=${page}&sort=${sort}`
        const res = await Network.get(url, this.getApiBaseHeaders())
        if (res.status !== 200) {
            throw "Invalid Status Code: " + res.status
        }
        return JSON.parse(res.body)
    }

    search = {
        /**
         * load search result
         * @param keyword {string}
         * @param options {string[]} - options from optionList
         * @param page {number}
         * @returns {Promise<{comics: Comic[], maxPage: number}>}
         */
        load: async (keyword, options, page) => {
            const sort = this.sortMap[options[0]] || "date"
            const filter = options[1] || "0"
            const key = JSON.stringify([keyword, sort, filter])
            let state = this.searchStates.get(key)
            if (filter !== "0" && (page === 1 || !state)) {
                let minPages = Number(filter)
                if (filter === "custom") {
                    const input = await UI.showInputDialog("最低页数", value =>
                        /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? null : "请输入正整数"
                    )
                    minPages = Number(input)
                }
                state = {minPages, pages: [0], maxPage: Infinity}
                this.searchStates.set(key, state)
            }
            if (!state?.minPages) {
                return this.parseComicListFromApi(await this.fetchSearchPage(keyword, sort, page))
            }

            // Each logical page maps to one API page with matching comics.
            const pages = state.pages
            if (page > state.maxPage) {
                return {comics: [], maxPage: state.maxPage}
            }
            let logical = Math.min(page, pages.length)
            let actual = pages[logical] ?? pages[logical - 1] + 1
            while (true) {
                const data = await this.fetchSearchPage(keyword, sort, actual)
                data.result = (data.result || []).filter(item => item.num_pages >= state.minPages)
                const remaining = (data.num_pages || 1) - actual
                if (data.result.length) {
                    pages[logical] = actual
                    if (logical === page) {
                        state.maxPage = Math.min(state.maxPage, logical + Math.max(0, remaining))
                        data.num_pages = state.maxPage
                        return this.parseComicListFromApi(data)
                    }
                    logical++
                }
                if (remaining <= 0) {
                    state.maxPage = Math.max(1, logical - 1)
                    return {comics: [], maxPage: state.maxPage}
                }
                await new Promise(resolve => setTimeout(resolve, 500))
                actual++
            }
        },

        // provide options for search
        optionList: [
            {
                options: this.categoryComics.ranking.options,
                label: "sort"
            },
            {
                options: ["0-不限", "20-20页", "50-50页", "100-100页", "custom-自定义"],
                label: "最低页数"
            }
        ],

        enableTagsSuggestions: true,
    }

    // favorite related
    favorites = {
        // whether support multi folders
        multiFolder: false,
        /**
         * add or delete favorite.
         * @param comicId {string}
         * @param folderId {string}
         * @param isAdding {boolean} - true for add, false for delete
         * @returns {Promise<any>} - return any value to indicate success
         */
        addOrDelFavorite: async (comicId, folderId, isAdding) => {
            comicId = this.normalizeComicId(comicId)
            let v2Url = `${this.apiBaseUrl}/galleries/${comicId}/favorite`
            let res = isAdding
                ? await this.sendAuthRequest("POST", v2Url)
                : await this.sendAuthRequest("DELETE", v2Url)
            if (res.status === 200) {
                return true
            }
            throw this.buildApiError(res, "Failed to update online favorites")
        },
        /**
         * load comics in a folder
         * @param page {number}
         * @param folder {string?} - folder id, null for non-multi-folder
         * @returns {Promise<{comics: Comic[], maxPage: number}>}
         */
        loadComics: async (page, folder) => {
            let apiUrl = `${this.apiBaseUrl}/favorites?page=${page}`
            let apiRes = await this.sendAuthRequest("GET", apiUrl)
            if (apiRes.status === 200) {
                return this.parseComicListFromApi(JSON.parse(apiRes.body))
            }
            throw this.buildApiError(apiRes, "Failed to load online favorites")
        }
    }

    /// single comic related
    comic = {
        /**
         * [Optional] provide configs for a thumbnail loading
         * @param url {string}
         * @returns {ImageLoadingConfig | Promise<ImageLoadingConfig>}
         *
         * `ImageLoadingConfig.modifyImage` and `ImageLoadingConfig.onLoadFailed` will be ignored.
         * They are not supported for thumbnails.
         */
        onThumbnailLoad: (url) => {
            return this._fixAndWrap(url)
        },
        onImageLoad: (url) => {
            return this._fixAndWrap(url)
        },
        /**
         * load comic info
         * @param id {string}
         * @returns {Promise<ComicDetails>}
         */
        loadInfo: async (id) => {
            id = this.normalizeComicId(id)

            let apiRes = await this.sendAuthRequest(
                "GET",
                `${this.apiBaseUrl}/galleries/${id}?include=related,favorite`,
            )
            if (apiRes.status === 200) {
                let data = JSON.parse(apiRes.body)

                let title = data?.title?.pretty || data?.title?.english || String(id)
                let englishTitle = data?.title?.english || ""
                let subtitle = englishTitle && englishTitle !== title ? englishTitle : ""
                let cover = this.toAbsoluteMediaUrl(data?.cover?.path || data?.thumbnail?.path || "", true)
                
                let tags = new Map();
                for (let tag of (data.tags || [])) {
                    this.rememberTag(tag)
                    let displayNamespace = this.tagNamespace(tag.type);
                    if (!tags.has(displayNamespace)) {
                            tags.set(displayNamespace, [])
                    }
                    tags.get(displayNamespace).push(tag.name)
                }

                let thumbnails = (data.pages || [])
                    .map(p => this.toAbsoluteMediaUrl(p.thumbnail, true))
                    .filter(Boolean)
                if (thumbnails.length === 0) {
                    let pagesRes = await this.sendAuthRequest(
                        "GET",
                        `${this.apiBaseUrl}/galleries/${id}`,
                    )
                    if (pagesRes.status === 200) {
                        let pagesData = JSON.parse(pagesRes.body)
                        thumbnails = (pagesData.pages || [])
                            .map(p => this.toAbsoluteMediaUrl(p.thumbnail, true))
                            .filter(Boolean)
                    }
                }

                let related = (data.related || []).map(e => this.parseComicFromApi(e))

                let comic = new ComicDetails({
                    id: String(id),
                    title: title || String(id),
                    subtitle: subtitle || "",
                    cover: cover || "",
                    tags: tags,
                    maxPage: data?.num_pages || 0,
                    uploadTime: this.formatTimestamp(data?.upload_date),
                    isFavorite: !!data?.is_favorited,
                    thumbnails: thumbnails,
                    related: related,
                    url: `${this.baseUrl}/g/${id}/`,
                })
                comic.csrfToken = ""
                return comic
            }

            let res = await Network.get(`${this.baseUrl}/g/${id}/`, {})
            if(res.status !== 200) {
                throw "Invalid Status Code: " + res.status
            }
            let document = new HtmlDocument(res.body)
            let coverEl = document.querySelector("div#cover > a > img")
            let cover = coverEl?.attributes?.["data-src"] || coverEl?.attributes?.["src"] || "";
            let mainTitle = document.querySelector("h1.title")?.text || "";
            let secondaryTitle = document.querySelector("h2.title")?.text || "";
            let title = secondaryTitle || mainTitle || String(id)
            let subtitle = mainTitle && mainTitle !== title ? mainTitle : ""
            if (!subtitle) {
                subtitle = ""
            }
            let tags = new Map();
            let uploadTimeRaw = document.querySelector("time")?.attributes?.["datetime"] || ""
            let uploadTime = ""
            if (uploadTimeRaw) {
                let parsed = new Date(Date.parse(uploadTimeRaw))
                if (!Number.isNaN(parsed.getTime())) {
                    const year = parsed.getFullYear()
                    const month = parsed.getMonth() + 1
                    const day = parsed.getDate()
                    const hour = parsed.getHours()
                    const minute = parsed.getMinutes()
                    uploadTime = `${year}-${month}-${day} ${hour}:${minute}`
                }
            }
            for (let field of document.querySelectorAll("div.tag-container")) {
                let name = field.nodes[0].text.trim().replaceAll(':', '')
                if(name === "Uploaded") {
                    continue;
                }
                let r = field.querySelectorAll("span.name").map(e => e.text);
                if(r.length > 0) {
                    tags.set(name, r)
                }
            }
            let isFavorite = this.isLogged && document.querySelector("button#favorite > span.text")?.text !== "Favorite"
            let thumbs = document.querySelectorAll("a.gallerythumb > img")
                .map(e => e.attributes?.["data-src"] || e.attributes?.["src"] || "")
                .filter(Boolean)
            let related = document.querySelectorAll("div.gallery").map(e => {
                return this.parseComic(e)
            })
            let csrfToken = ''
            try {
                let script = document.querySelectorAll("script").find((e) => {
                    return e.text.includes("csrf_token")
                }).text
                csrfToken = script.split("csrf_token: \"")[1].split("\",")[0]
            }
            catch (e) {
                // pass
            }
            let comic = new ComicDetails({
                id: String(id),
                title: title || String(id),
                subtitle: subtitle || "",
                cover: cover || "",
                tags: tags,
                uploadTime: uploadTime || "",
                isFavorite: isFavorite,
                thumbnails: thumbs,
                related: related,
                url: `${this.baseUrl}/g/${id}/`,
            })
            comic.csrfToken = csrfToken
            return comic
        },
        /**
         * load images of a chapter
         * @param comicId {string}
         * @param epId {string?}
         * @returns {Promise<{images: string[]}>}
         */
        loadEp: async (comicId, epId) => {
            comicId = this.normalizeComicId(comicId)

            let apiRes = await this.sendAuthRequest(
                "GET",
                `${this.apiBaseUrl}/galleries/${comicId}`,
            )
            if (apiRes.status === 200) {
                let apiData = JSON.parse(apiRes.body)
                const low = this.loadSetting("imageQuality") === "low"
                const images = (apiData.pages || []).map(page =>
                    low && page.thumbnail
                        ? this.toAbsoluteMediaUrl(page.thumbnail, true)
                        : this.toAbsoluteMediaUrl(page.path)
                )
                if (images.length > 0) {
                    return { images: images }
                }
            } else {
                throw "Invalid Status Code: " + apiRes.status
            }
        },
        /**
         * [Optional] load comments
         * @param comicId {string}
         * @param subId {string?} - ComicDetails.subId
         * @param page {number}
         * @param replyTo {string?} - commentId to reply, not null when reply to a comment
         * @returns {Promise<{comments: Comment[], maxPage: number?}>}
         */
        loadComments: async (comicId, subId, page, replyTo) => {
            comicId = this.normalizeComicId(comicId)
            let res = await this.sendAuthRequest(
                "GET",
                `${this.apiBaseUrl}/galleries/${comicId}/comments`,
            )
            if(res.status !== 200) {
                throw "Invalid Status Code: " + res.status
            }
            let data = JSON.parse(res.body)
            let comments = (data.result || []).map(c => {
                return new Comment({
                    userName: c.poster.username,
                    avatar: this.toAbsoluteMediaUrl(c.poster.avatar_url, false),
                    content: c.body,
                    time: typeof c.post_date === "number"
                        ? this.formatTimestamp(c.post_date)
                        : String(c.post_date),
                })
            })
            return {
                comments: comments,
                maxPage: data.num_pages || 1
            }
        },
        /**
         * [Optional] send a comment, return any value to indicate success
         * @param comicId {string}
         * @param subId {string?} - ComicDetails.subId
         * @param content {string}
         * @param replyTo {string?} - commentId to reply, not null when reply to a comment
         * @returns {Promise<any>}
         */
        sendComment: async (comicId, subId, content, replyTo) => {
            throw "Not implemented"
        },
        // {string?} - regex string, used to identify comic id from user input
        idMatch: "^(\\d+|nh\\d+|nhentai\\d+)$",
        /**
         * [Optional] Handle tag click event
         * @param namespace {string}
         * @param tag {string}
         * @returns {{action: string, keyword: string, param: string?}}
         */
        onClickTag: (namespace, tag) => {
            return {
                action: 'category',
                keyword: tag,
                param: namespace,
            }
        },
        link: {
            domains: [
                'nhentai.net',
            ],
            linkToId: (url) => {
                let regex = /\/g\/(\d+)\/?$/g
                let match = regex.exec(url)
                if(match) {
                    return match[1]
                }
                return null
            }
        },
        enableTagsTranslate: true,
    }
}
