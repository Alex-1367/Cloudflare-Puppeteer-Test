import puppeteer from '@cloudflare/puppeteer';

interface Env {
  MYBROWSER: Fetcher;
  API_SECRET_KEY: string;
}

export default {
   async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const targetUrl = url.searchParams.get('url');

    const authHeader = request.headers.get('X-API-Key') || request.headers.get('Authorization')?.replace('Bearer ', '');
    const validApiKey = env.API_SECRET_KEY;

    // Block requests without valid API key
    if (!validApiKey || authHeader !== validApiKey) {
      return new Response(
        JSON.stringify({
          error: 'Unauthorized',
          message: 'Valid X-API-Key header required'
        }),
        {
          status: 401,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    }

    if (url.pathname === '/limits') {
      try {
        // The limits() method returns your current remaining allowance [citation:4]
        const limitsInfo = await puppeteer.limits(env.MYBROWSER);

        return new Response(
          JSON.stringify({
            success: true,
            limits: limitsInfo,
            // Documentation reference for the returned fields
            docs: "allowedBrowserAcquisitions = remaining browser launches for this period",
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (error) {
        return new Response(
          JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Could not fetch limits',
          }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    if (url.pathname === '/screenshot' && targetUrl) {
      console.log(`📸 Taking FULL PAGE screenshot of: ${targetUrl}`);

      let browser: any = null;
      let page: any = null;

      try {
        browser = await puppeteer.launch(env.MYBROWSER);
        page = await browser.newPage();

        // Set initial viewport
        await page.setViewport({ width: 1280, height: 800 });

        // Navigate to the page
        await page.goto(targetUrl, { waitUntil: 'networkidle0', timeout: 30000 });

        // KEY FIX: Get the actual page height
        const bodyHeight = await page.evaluate(() => document.body.scrollHeight);
        console.log(`📏 Page body height: ${bodyHeight}px`);

        // Resize viewport to full page height
        await page.setViewport({ width: 1280, height: bodyHeight });
        console.log(`🖼️ Viewport resized to: 1280x${bodyHeight}`);

        // Wait a moment for any layout shifts after resize
        await new Promise(resolve => setTimeout(resolve, 500));

        // Take FULL PAGE screenshot
        const screenshot = await page.screenshot({
          fullPage: true,
          captureBeyondViewport: true
        });

        console.log(`✅ Screenshot captured: ${screenshot.length} bytes`);

        await browser.disconnect();

        // Return PNG image directly
        return new Response(screenshot, {
          headers: {
            'Content-Type': 'image/png',
            'Content-Disposition': `inline; filename="screenshot-${Date.now()}.png"`
          }
        });
      } catch (error) {
        console.error('❌ Screenshot error:', error);
        if (browser) await browser.close().catch(console.error);
        return new Response(
          JSON.stringify({ error: error instanceof Error ? error.message : 'Screenshot failed' }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }


    if (!targetUrl) {
      return new Response(
        JSON.stringify({ error: 'Please provide a "url" parameter' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    console.log(`📡 Navigating to: ${targetUrl}`);

    let browser: any = null;
    let page: any = null;

    try {
      // Step 1: Launch browser with proper binding
      browser = await puppeteer.launch(env.MYBROWSER);
      console.log('✅ Browser launched');

      // Step 2: Open a new page
      page = await browser.newPage();
      console.log('📄 New page created');

      // Step 3: Set viewport and user agent to appear as a normal browser
      await page.setViewport({ width: 1280, height: 800 });
      await page.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      );
      console.log('⚙️ Viewport and user agent configured');

      // Step 4: Navigate with networkidle0 wait strategy
      await page.goto(targetUrl, {
        waitUntil: 'networkidle0', // Wait for full JS execution
        timeout: 30000,
      });
      console.log('🌐 Page loaded, JavaScript executed');

      // Step 5: Extract rendered HTML
      const html = await page.content();
      console.log(`📄 Extracted ${html.length} characters of HTML`);

      // Step 6: Extract additional data for demonstration
      const pageData = await page.evaluate(() => {
        // Extract all links with their URLs and text
        const links = Array.from(document.querySelectorAll('a')).map(link => ({
          href: link.href,
          text: link.innerText?.trim().slice(0, 100) || '(no text)',
        }));

        // Extract all forms with their actions, methods, and input fields
        const forms = Array.from(document.querySelectorAll('form')).map(form => ({
          action: form.action || '(not specified)',
          method: form.method || 'GET',
          id: form.id || '(no id)',
          inputs: Array.from(form.querySelectorAll('input, textarea, select')).map(input => ({
            name: (input as HTMLInputElement).name || '(unnamed)',
            type: (input as HTMLInputElement).type || 'unknown',
            placeholder: (input as HTMLInputElement).placeholder || '',
          })),
        }));

        // Extract all images with their sources and alt text
        const images = Array.from(document.querySelectorAll('img')).map(img => ({
          src: img.src,
          alt: img.alt || '(no alt text)',
        }));

        return {
          title: document.title,
          url: window.location.href,
          bodyTextPreview: document.body?.innerText?.slice(0, 500),
          linksCount: document.querySelectorAll('a').length,
          linksList: links.slice(0, 100), // Limit to 100 links to avoid response size issues
          imagesCount: document.querySelectorAll('img').length,
          imagesList: images.slice(0, 50), // Limit to 50 images
          formsCount: document.querySelectorAll('form').length,
          formsList: forms, // Forms are usually small
        };
      });
      console.log('📊 Page metadata extracted');

      // Step 7: (Optional) Take a screenshot for debugging
      // REMOVED: Screenshot from main response to avoid truncation
      // const screenshot = await page.screenshot({ fullPage: false });

      // Step 8: Store screenshot in KV (optional - uncomment if you have KV binding)
      // await env.KV.put(`${Date.now()}.png`, screenshot);

      // Step 9: Disconnect without closing to reuse session
      await browser.disconnect();
      console.log('✅ Session preserved for reuse');

      // Return the parsed data WITHOUT screenshot
      return new Response(
        JSON.stringify({
          success: true,
          url: targetUrl,
          rendered: true,
          data: pageData,
          htmlLength: html.length,
          screenshotUrl: `${new URL(request.url).origin}/screenshot?url=${encodeURIComponent(targetUrl)}`, // Link to screenshot endpoint
        }),
        { headers: { 'Content-Type': 'application/json' } }
      );
    } catch (error) {
      console.error('❌ Error:', error);

      // Close browser on error to free resources
      if (browser) {
        await browser.close().catch(console.error);
      }

      return new Response(
        JSON.stringify({
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error occurred',
          url: targetUrl,
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }
  },
};