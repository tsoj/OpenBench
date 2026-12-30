/* Keeps results up to date without reloading the page.
 *
 * Fetches the page that is open again every few seconds, and copies over what changed in
 * the parts listed in LIVE. It needs nothing from the server but the pages themselves, and
 * does nothing on pages without such parts. Everything else, like the form on the page of
 * a test, is left alone. Loaded by one line in Templates/OpenBench/base.html. After
 * editing, bump the ?N on that line. */

(function() {

    const INTERVAL = 10000;
    const TIMEOUT  = 30000;

    const LIVE = [
        '.test-list',                  // Lists of tests: index, user, greens, search
        '#pagebrowse',
        '#long-statblock',             // The page of a test, tune or datagen
        '#actions > .anchor-container',
    ];

    // Which test a row of a list is about, so that rows move along with their test
    const test_of = node => node?.nodeName == 'TR' ? node.querySelector('.name-line a')?.getAttribute('href') : undefined;

    // Make `old` like `new_`, touching only what differs, so that links stay clickable and
    // selected text stays selected
    function morph(old, new_) {

        if (old.nodeType != new_.nodeType || old.nodeName != new_.nodeName)
            return old.replaceWith(document.importNode(new_, true));

        if (old.nodeType != Node.ELEMENT_NODE) {
            if (old.nodeValue != new_.nodeValue) old.nodeValue = new_.nodeValue;
            return;
        }

        for (const { name } of [...old.attributes])
            if (!new_.hasAttribute(name)) old.removeAttribute(name);

        for (const { name, value } of new_.attributes)
            if (old.getAttribute(name) != value) old.setAttribute(name, value);

        [...new_.childNodes].forEach((node, i) => {

            let current = old.childNodes[i];

            if (test_of(current) != test_of(node)) {
                const moved = test_of(node) && [...old.childNodes].slice(i).find(other => test_of(other) == test_of(node));
                current = old.insertBefore(moved || document.importNode(node, true), current || null);
            }

            if (current) morph(current, node);
            else old.append(document.importNode(node, true));
        });

        while (old.childNodes.length > new_.childNodes.length) old.lastChild.remove();
    }

    // Tables on the page of a test, which upstream's workload_utils.js fills in
    function refresh_tables() {

        const id = location.pathname.match(/^\/(?:test|tune|datagen)\/(\d+)/)?.[1];
        if (!id) return;

        fetch_summary(id);

        // Only if they have been opened
        if (document.querySelector('#results-container tr')) fetch_results(id);
        if (document.querySelector('#spsa-digest-body-container tr')) fetch_spsa_digest(id);
    }

    let timer, request;

    async function update() {

        request?.abort();
        request = new AbortController();

        const timeout = setTimeout(controller => controller.abort(), TIMEOUT, request);

        try {
            const response = await fetch(location.href, { cache: 'no-store', signal: request.signal });
            if (!response.ok || response.redirected) return;

            const page = new DOMParser().parseFromString(await response.text(), 'text/html');
            const stats = document.querySelector('#long-statblock')?.textContent;

            for (const selector of LIVE) {
                const old = document.querySelectorAll(selector), new_ = page.querySelectorAll(selector);
                if (old.length == new_.length) old.forEach((node, i) => morph(node, new_[i]));
            }

            if (document.querySelector('#long-statblock')?.textContent != stats) refresh_tables();
        }

        catch (error) {} // Offline, or the server is restarting. Try again next time

        finally { clearTimeout(timeout); schedule(); }
    }

    function schedule(delay = INTERVAL) {
        clearTimeout(timer);
        if (!document.hidden) timer = setTimeout(update, delay);
    }

    document.addEventListener('DOMContentLoaded', () => {

        if (!document.querySelector('.test-list, #long-statblock')) return;

        schedule();

        // Not while the tab is in the background, but at once when it is back
        document.addEventListener('visibilitychange', () => schedule(0));

        // Stay out of the way when a link is followed: messages like "Test was approved" are
        // shown on whichever page is loaded next, and that should not be ours
        window.addEventListener('beforeunload', () => { request?.abort(); schedule(); });
    });
})();
