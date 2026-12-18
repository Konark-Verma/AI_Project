package com.travelplanner.backend.service;

import com.travelplanner.backend.dto.AuthResponse;
import com.travelplanner.backend.dto.LoginRequest;
import com.travelplanner.backend.dto.OtpChallengeResponse;
import com.travelplanner.backend.dto.RegisterRequest;
import com.travelplanner.backend.dto.VerifyOtpRequest;
import com.travelplanner.backend.entity.User;
import com.travelplanner.backend.exception.DuplicateEmailException;
import com.travelplanner.backend.exception.InvalidOtpException;
import com.travelplanner.backend.exception.OtpDeliveryException;
import com.travelplanner.backend.repository.UserRepository;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Manages 2-step OTP verification challenges for login and registration,
 * delivering 6-digit PINs via email (Gmail SMTP) unless local test mode is enabled.
 */
@Service
public class OtpService {

    private static final Logger log = LoggerFactory.getLogger(OtpService.class);
    private static final long OTP_TTL_SECONDS = 300L;
    private static final int MAX_ATTEMPTS = 5;

    private final AuthService authService;
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final ObjectProvider<JavaMailSender> mailSenderProvider;
    private final SecureRandom secureRandom = new SecureRandom();
    private final Map<String, OtpChallenge> challenges = new ConcurrentHashMap<>();
    private final boolean exposeDevOtp;
    private final String mailUsername;
    private final String mailPassword;
    private final String fromAddress;

    public OtpService(
            AuthService authService,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            ObjectProvider<JavaMailSender> mailSenderProvider,
            @Value("${security.otp.expose-dev-code:false}") boolean exposeDevOtp,
            @Value("${spring.mail.username:}") String mailUsername,
            @Value("${spring.mail.password:}") String mailPassword,
            @Value("${security.otp.from-address:}") String fromAddress
    ) {
        this.authService = authService;
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.mailSenderProvider = mailSenderProvider;
        this.exposeDevOtp = exposeDevOtp;
        this.mailUsername = mailUsername == null ? "" : mailUsername.trim();
        this.mailPassword = mailPassword == null ? "" : mailPassword.trim();
        this.fromAddress = fromAddress == null ? "" : fromAddress.trim();
    }

    public OtpChallengeResponse requestLoginOtp(LoginRequest request) {
        User user = authService.authenticateCredentials(request.email(), request.password());
        cleanupExpired();
        String challengeId = UUID.randomUUID().toString();
        String code = generateSixDigitCode();
        deliverOtpIfRequired(user.getEmail(), code, "sign-in");
        challenges.put(challengeId, OtpChallenge.forLogin(
                user.getEmail(),
                code,
                Instant.now().plusSeconds(OTP_TTL_SECONDS)
        ));
        return buildChallengeResponse(
                challengeId,
                user.getEmail(),
                code,
                exposeDevOtp
                        ? "Verification code generated for " + maskEmail(user.getEmail())
                        : "A 6-digit verification PIN was sent to " + maskEmail(user.getEmail()) + "."
        );
    }

    public OtpChallengeResponse requestRegisterOtp(RegisterRequest request) {
        String normalizedEmail = request.email().trim().toLowerCase();
        if (userRepository.existsByEmail(normalizedEmail)) {
            throw new DuplicateEmailException("An account with this email already exists");
        }
        cleanupExpired();
        String challengeId = UUID.randomUUID().toString();
        String code = generateSixDigitCode();
        String encodedHash = passwordEncoder.encode(request.password());
        deliverOtpIfRequired(normalizedEmail, code, "account registration");
        challenges.put(challengeId, OtpChallenge.forRegister(
                request.name().trim(),
                normalizedEmail,
                encodedHash,
                code,
                Instant.now().plusSeconds(OTP_TTL_SECONDS)
        ));
        return buildChallengeResponse(
                challengeId,
                normalizedEmail,
                code,
                exposeDevOtp
                        ? "Verification code generated for " + maskEmail(normalizedEmail)
                        : "A 6-digit verification PIN was sent to " + maskEmail(normalizedEmail) + "."
        );
    }

    public OtpChallengeResponse resendOtp(String challengeId) {
        cleanupExpired();
        OtpChallenge existing = challenges.get(challengeId);
        if (existing == null || existing.isExpired()) {
            challenges.remove(challengeId);
            throw new InvalidOtpException("Verification session expired. Please submit your details again.");
        }
        String freshCode = generateSixDigitCode();
        deliverOtpIfRequired(existing.email(), freshCode, existing.isRegistration() ? "account registration" : "sign-in");
        challenges.put(challengeId, existing.refreshed(freshCode, Instant.now().plusSeconds(OTP_TTL_SECONDS)));
        return buildChallengeResponse(
                challengeId,
                existing.email(),
                freshCode,
                exposeDevOtp
                        ? "A fresh verification code was generated for " + maskEmail(existing.email())
                        : "A fresh 6-digit verification PIN was sent to " + maskEmail(existing.email()) + "."
        );
    }

    @Transactional
    public AuthResponse verifyOtp(VerifyOtpRequest request) {
        cleanupExpired();
        OtpChallenge challenge = challenges.get(request.challengeId());
        if (challenge == null || challenge.isExpired()) {
            challenges.remove(request.challengeId());
            throw new InvalidOtpException("Verification session expired. Please request a new code.");
        }

        if (!constantTimeEquals(challenge.code(), request.otp().trim())) {
            int nextAttempts = challenge.attempts() + 1;
            if (nextAttempts >= MAX_ATTEMPTS) {
                challenges.remove(request.challengeId());
                throw new InvalidOtpException("Too many incorrect attempts. Please request a new verification code.");
            }
            challenges.put(request.challengeId(), challenge.withAttempts(nextAttempts));
            int remaining = MAX_ATTEMPTS - nextAttempts;
            throw new InvalidOtpException("Invalid 6-digit code. " + remaining + " attempt(s) remaining.");
        }

        challenges.remove(request.challengeId());
        if (challenge.isRegistration()) {
            User saved = authService.createPreEncodedUser(
                    challenge.pendingName(),
                    challenge.email(),
                    challenge.pendingPasswordHash()
            );
            return authService.issueAuthResponse(saved);
        }

        User existing = authService.findByEmail(challenge.email());
        return authService.issueAuthResponse(existing);
    }

    private void deliverOtpIfRequired(String recipientEmail, String code, String actionLabel) {
        if (exposeDevOtp) {
            log.info("Test mode OTP generated for {} ({})", maskEmail(recipientEmail), actionLabel);
            return;
        }
        JavaMailSender mailSender = mailSenderProvider.getIfAvailable();
        if (mailSender == null || mailUsername.isBlank() || mailPassword.isBlank()) {
            throw new OtpDeliveryException(
                    "Gmail OTP delivery is not configured on the server. Set MAIL_USERNAME (your Gmail address) "
                            + "and MAIL_PASSWORD (16-character Google App Password) in backend/.env and restart."
            );
        }

        SimpleMailMessage mail = new SimpleMailMessage();
        mail.setFrom(fromAddress.isBlank() ? mailUsername : fromAddress);
        mail.setTo(recipientEmail);
        mail.setSubject("Your Meridian 6-digit verification PIN");
        mail.setText(
                "Hello,\n\n"
                        + "Your Meridian 6-digit PIN to complete " + actionLabel + " is:\n\n"
                        + "    " + code + "\n\n"
                        + "This PIN expires in 5 minutes. If you did not request this, you can safely ignore this email.\n\n"
                        + "— Meridian"
        );
        try {
            mailSender.send(mail);
            log.info("Sent 6-digit {} OTP email to {}", actionLabel, maskEmail(recipientEmail));
        } catch (MailException ex) {
            log.error("Failed to send OTP email to {}: {}", maskEmail(recipientEmail), ex.getMessage());
            throw new OtpDeliveryException(
                    "Unable to send verification PIN to " + maskEmail(recipientEmail)
                            + ". Verify MAIL_USERNAME and your 16-character Gmail App Password in backend/.env.",
                    ex
            );
        }
    }

    private OtpChallengeResponse buildChallengeResponse(String id, String email, String code, String message) {
        return new OtpChallengeResponse(
                id,
                maskEmail(email),
                OTP_TTL_SECONDS,
                exposeDevOtp ? "local-dev" : "email",
                exposeDevOtp ? code : null,
                message
        );
    }

    private String generateSixDigitCode() {
        return String.format("%06d", secureRandom.nextInt(1_000_000));
    }

    private static boolean constantTimeEquals(String expected, String provided) {
        return MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                provided.getBytes(StandardCharsets.UTF_8)
        );
    }

    private void cleanupExpired() {
        Instant now = Instant.now();
        challenges.entrySet().removeIf(entry -> entry.getValue().expiresAt().isBefore(now));
    }

    private static String maskEmail(String email) {
        int atIdx = email.indexOf('@');
        if (atIdx <= 1) return email;
        String local = email.substring(0, atIdx);
        String domain = email.substring(atIdx);
        return local.charAt(0) + "***" + local.charAt(local.length() - 1) + domain;
    }

    private record OtpChallenge(
            boolean isRegistration,
            String pendingName,
            String email,
            String pendingPasswordHash,
            String code,
            Instant expiresAt,
            int attempts
    ) {
        static OtpChallenge forLogin(String email, String code, Instant expiresAt) {
            return new OtpChallenge(false, null, email, null, code, expiresAt, 0);
        }

        static OtpChallenge forRegister(String name, String email, String hash, String code, Instant expiresAt) {
            return new OtpChallenge(true, name, email, hash, code, expiresAt, 0);
        }

        OtpChallenge withAttempts(int nextAttempts) {
            return new OtpChallenge(isRegistration, pendingName, email, pendingPasswordHash, code, expiresAt, nextAttempts);
        }

        OtpChallenge refreshed(String nextCode, Instant nextExpiry) {
            return new OtpChallenge(isRegistration, pendingName, email, pendingPasswordHash, nextCode, nextExpiry, 0);
        }

        boolean isExpired() {
            return Instant.now().isAfter(expiresAt);
        }
    }
}
