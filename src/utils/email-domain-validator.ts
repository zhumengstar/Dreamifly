import { db } from '@/db';
import { allowedEmailDomain } from '@/db/schema';
import { eq } from 'drizzle-orm';

/**
 * 从邮箱地址中提取域名
 */
export function extractDomainFromEmail(email: string): string | null {
  const parts = email.split('@');
  if (parts.length !== 2) {
    return null;
  }
  return parts[1].toLowerCase();
}

/**
 * 验证邮箱域名是否允许注册。
 * 当前业务要求：任意合法邮箱格式均可注册，不再维护域名白名单限制。
 * 保留该函数名是为了兼容现有注册路由、后台用户筛选和历史代码调用。
 */
export async function isEmailDomainAllowed(email: string): Promise<boolean> {
  const domain = extractDomainFromEmail(email);
  if (!domain) {
    return false;
  }

  // 域名只做基础合法性校验：至少包含一个点，标签由字母/数字/连字符组成，TLD 至少 2 位。
  const domainRegex = /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/;
  return domainRegex.test(domain);
}

/**
 * 历史兼容：曾限制 163 邮箱只能使用纯数字账号。
 * 当前业务要求任意合法邮箱可注册，因此不再对 163 做特殊限制。
 */
export function isValid163Email(email: string): boolean {
  return typeof email === 'string';
}

/**
 * 获取所有启用的邮箱域名列表
 */
export async function getAllowedEmailDomains(): Promise<string[]> {
  try {
    const result = await db
      .select({ domain: allowedEmailDomain.domain })
      .from(allowedEmailDomain)
      .where(eq(allowedEmailDomain.isEnabled, true));

    return result.map((r) => r.domain);
  } catch (error) {
    console.error('Error fetching allowed email domains:', error);
    return [];
  }
}

