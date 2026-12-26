package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * Tells the admins on Telegram ({@link AdminChats}) that a user who deleted their account left campaigns without an
 * owner, which are the admins' to give to somebody or delete: one message for each account deleted.
 */
@Slf4j
@Component
class OwnerlessNotices {

    /** How many of the campaigns are named; the rest are counted. */
    static final int NAMED = 10;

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
            String text = text(left.names());
            admins.all().forEach(chatId -> telegram.send(chatId, text));
        } catch (RuntimeException e) {
            log.warn("Could not tell the admins of the campaigns left without an owner", e);
        }
    }

    @NonNull String text(List<String> names) {
        StringBuilder text = new StringBuilder("A user deleted their account and left ")
                .append(names.size() == 1 ? "a campaign" : names.size() + " campaigns")
                .append(" without an owner: ")
                .append(String.join(", ", names.subList(0, Math.min(NAMED, names.size()))));
        if (names.size() > NAMED) {
            text.append(" and ").append(names.size() - NAMED).append(" more");
        }
        text.append('.');
        if (!publicUrl.isEmpty()) {
            text.append("\nGive to somebody or delete: ").append(publicUrl).append("/#/admin");
        }
        return text.toString();
    }
}
