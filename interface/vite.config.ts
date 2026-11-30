import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';
import Icons from 'unplugin-icons/vite';
import viteLittleFS from './vite-plugin-littlefs';
import tailwindcss from '@tailwindcss/vite';

function withTrailingSlash(url: string): string {
	return url.endsWith('/') ? url : `${url}/`;
}


function normalizeTarget(raw: string, scheme: 'http' | 'ws'): string {
	const value = raw.trim();
	if (!value) return '';
	const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
	const withScheme = hasScheme ? value : `${scheme}://${value}`;
	if (!hasScheme) {
		console.warn(
			`[vite.config] адрес прокси «${value}» указан без схемы — используется «${withScheme}». Проверьте interface/.env.`
		);
	}
	return withTrailingSlash(withScheme);
}

export default defineConfig(({ mode }) => {
	const env = loadEnv(mode, process.cwd(), '');
	const httpTarget = normalizeTarget(env.DEV_OC_PROXY_HTTP || '', 'http') || 'http://127.0.0.1/';
	// WebSocket-прокси должен иметь ws/wss-схему: http-адрес в DEV_OC_PROXY_WS
	// молча уводил бы сокет не туда.
	const configuredWsTarget = normalizeTarget(env.DEV_OC_PROXY_WS || '', 'ws');
	const wsTarget = withTrailingSlash(
		(configuredWsTarget || httpTarget).replace(/^http:/, 'ws:').replace(/^https:/, 'wss:')
	);

	const config = {
		test: {
			environment: 'jsdom',
			include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
			setupFiles: ['tests/setup.ts'],
			deps: {
				inline: [/@sveltejs\/kit/]
			},
			coverage: {
				provider: 'v8',
				exclude: [
					'**/node_modules/**',
					'**/*.test.ts',
					'**/*.spec.ts',
					'**/tests/lib/*ExpectedRequests.ts'
				]
			}
		},
		// Чтобы в тестах (jsdom) подгружалась браузерная сборка Svelte, а не серверная (mount недоступен на сервере)
		resolve: {
			conditions: ['browser', 'import', 'module', 'svelte', 'default']
		},
		css: {
			preprocessorOptions: {
				scss: {
					api: 'modern-compiler'
				}
			}
		},
		plugins: [
			sveltekit(),
			Icons({
				compiler: 'svelte'
			}),
			tailwindcss(),
			// Shorten file names for LittleFS 32 char limit
			viteLittleFS()
		],
		server: {
			proxy: {
				// DEV_OC_PROXY_HTTP / DEV_OC_PROXY_WS в interface/.env (см. .env.example)
				'/rest': {
					target: httpTarget,
					changeOrigin: true
				},
				'/ws': {
					target: wsTarget,
					changeOrigin: true,
					ws: true
				}
			}
		}
	};

	return config;
});
