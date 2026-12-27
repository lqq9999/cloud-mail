// Brevo 发信渠道：当后台 Resend Token 填的是 Brevo API Key（xkeysib- 开头）时走这里。
// 这样不用改后台设置界面，填 Resend 的 Key 还是走 Resend，填 Brevo 的 Key 就走 Brevo。

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';

export function isBrevoToken(token) {
	return typeof token === 'string' && token.startsWith('xkeysib-');
}

function toAddressList(addresses = []) {
	return addresses.map(email => ({ email }));
}

// 把 Cloud Mail 的发送参数转成 Brevo 的请求体。
// attachments 需先转成 { filename, content(base64) } 形式传入。
export function buildBrevoPayload(params, attachments = []) {
	const payload = {
		sender: { name: params.name, email: params.accountEmail },
		to: toAddressList(params.receiveEmail),
		subject: params.subject
	};

	if (params.ccEmail?.length > 0) {
		payload.cc = toAddressList(params.ccEmail);
	}
	if (params.bccEmail?.length > 0) {
		payload.bcc = toAddressList(params.bccEmail);
	}
	if (params.text) {
		payload.textContent = params.text;
	}
	if (params.html) {
		payload.htmlContent = params.html;
	}
	if (!payload.textContent && !payload.htmlContent) {
		payload.textContent = '';
	}
	if (attachments.length > 0) {
		payload.attachment = attachments.map(item => ({
			name: item.filename,
			content: item.content
		}));
	}
	if (params.sendType === 'reply' && params.messageId) {
		payload.headers = {
			'in-reply-to': params.messageId,
			'references': params.messageId
		};
	}

	return payload;
}

// 返回格式与 Resend SDK 对齐：成功 { data: { id } }，失败 { error: { message } }。
export async function sendByBrevo(token, params, attachments = [], fetchFn = fetch) {
	let response;
	try {
		response = await fetchFn(BREVO_API_URL, {
			method: 'POST',
			headers: {
				'api-key': token,
				'content-type': 'application/json',
				'accept': 'application/json'
			},
			body: JSON.stringify(buildBrevoPayload(params, attachments))
		});
	} catch (error) {
		return { error: { message: `Brevo 请求失败：${error.message}` } };
	}

	let body = null;
	try {
		body = await response.json();
	} catch {
		// 非 JSON 响应按状态码报错
	}

	if (!response.ok) {
		const message = body?.message || body?.code || `HTTP ${response.status}`;
		return { error: { message: `Brevo 发送失败：${message}` } };
	}

	return { data: { id: body?.messageId || null } };
}

// 分开发送：Brevo 没有批量接口，逐个收件人单独发送，返回格式与 Resend 批量对齐。
// 中途失败时已发出的不回滚，error 里带上失败原因和已成功数量。
export async function sendBatchByBrevo(token, params, attachments = [], fetchFn = fetch) {
	const data = [];
	for (const address of params.receiveEmail) {
		const result = await sendByBrevo(token, { ...params, receiveEmail: [address] }, attachments, fetchFn);
		if (result.error) {
			return {
				data: { data },
				error: { message: `${result.error.message}（已成功发送 ${data.length}/${params.receiveEmail.length} 封）` }
			};
		}
		data.push({ id: result.data.id });
	}
	return { data: { data } };
}
