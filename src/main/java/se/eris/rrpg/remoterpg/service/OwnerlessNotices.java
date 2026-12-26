package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Tells the admins on Telegram ({@link AdminChats}) that a user who deleted their account left campaigns without an
 * owner, which are the admins' to give to somebody or delete: one message for each account deleted.
 */
@Slf4j
@Component
class OwnerlessNotices {

    private final AdminChats admins;
    private final TelegramMessages telegram;
    private final String publicUrl;

    OwnerlessNotices(AdminChats admins, TelegramMessages telegram, @Value("${rrpg.public-url:}") String publicUrl) {
        this.admins = admins;
        this.telegram = telegram;
        this.publicUrl = publicUrl.strip().replaceAll("/+$", "");
    }

    /** Tells of them. The account's deletion goes on whether or not that works: the home page counts them too. */
    @EventListener
    void left(CampaignsLeft left) {
        if (!telegram.enabled()) {
            return;
        }
        try {
            String text = text(left.count());
            admins.all().forEach(chatId -> telegram.send(chatId, text));
        } catch (RuntimeException e) {
            log.warn("Could not tell the admins of the campaigns left without an owner", e);
        }
    }

    /** The message. The campaigns are not named: their names are of the users' choosing, and the page has them. */
    @NonNull String text(int count) {
        String told = "A user deleted their account and left " + (count == 1 ? "a campaign" : count + " campaigns")
                + " without an owner.";
        return publicUrl.isEmpty() ? told : told + "\nGive to somebody or delete: " + publicUrl + "/#/admin";
    }
}
