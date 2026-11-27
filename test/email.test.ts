import SteamID from "steamid";
import { describe, expect, it } from "vitest";
import { CommunityNamespace } from "../src/community/CommunityNamespace.js";
import type { ConfirmationManager } from "../src/community/confirmations.js";
import { SteamError, SteamSessionExpiredError } from "../src/core/errors.js";
import type { HttpClient, HttpResponse } from "../src/http/HttpClient.js";
import type { WebApiClient } from "../src/http/webApi.js";
import type { SessionManager } from "../src/session/SessionManager.js";

// Excerpt of a live store.steampowered.com/account/ page (email replaced).
const accountPage = (email: string) => `
			<div class="account_setting_sub_block">
				Country:								<span class="account_data_field">Hungary</span>
			</div>
			<div class="account_header_line">
				<div><img src="https://store.fastly.steamstatic.com/public/images/account/icon_email.png">Contact Info</div>
			</div>
			<div class="account_setting_block">
				<div class="account_setting_sub_block">
										<div>
						<div><span class="account_manage_label">Email address:</span> <span class="account_data_field">${email}</span></div>
						<div>
							<span class="account_manage_label">Status:</span>
							<a class="account_data_field" href="https://support.steampowered.com/kb_article.php?ref=5151-RUAS-1543">Verified</a>
						</div>
					</div>
				</div>
			</div>`;

function makeCommunity(res: Partial<HttpResponse<string>>) {
  const urls: string[] = [];
  const http = {
    get: async (url: string) => {
      urls.push(url);
      return { statusCode: 200, headers: {}, body: "", ...res };
    },
  };
  const session = {
    steamID: new SteamID("76561198000000000"),
    async getAccessToken() {},
  } as unknown as SessionManager;
  const community = new CommunityNamespace(
    http as unknown as HttpClient,
    session,
    {} as unknown as ConfirmationManager,
    {} as unknown as WebApiClient,
  );
  return { community, urls };
}

describe("CommunityNamespace.getEmail", () => {
  it("scrapes the email from the store account page", async () => {
    const { community, urls } = makeCommunity({ body: accountPage("bot_one@example.com") });
    expect(await community.getEmail()).toBe("bot_one@example.com");
    expect(urls).toEqual(["https://store.steampowered.com/account/"]);
  });

  it("decodes HTML entities", async () => {
    const { community } = makeCommunity({ body: accountPage("o&#039;neil&amp;co@example.com") });
    expect(await community.getEmail()).toBe("o'neil&co@example.com");
  });

  it("maps a login redirect to SteamSessionExpiredError", async () => {
    const { community } = makeCommunity({
      statusCode: 302,
      headers: { location: "https://store.steampowered.com/login/?redir=account%2F" },
    });
    await expect(community.getEmail()).rejects.toBeInstanceOf(SteamSessionExpiredError);
  });

  it("throws when the page has no email field", async () => {
    const { community } = makeCommunity({ body: "<html><body>nothing here</body></html>" });
    const err = await community.getEmail().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SteamError);
    expect((err as Error).message).toMatch(/email address/);
  });
});
