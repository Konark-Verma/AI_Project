package com.travelplanner.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.travelplanner.backend.dto.AuthResponse;
import com.travelplanner.backend.dto.OtpChallengeResponse;
import com.travelplanner.backend.dto.RegisterRequest;
import com.travelplanner.backend.dto.VerifyOtpRequest;
import com.travelplanner.backend.entity.User;
import com.travelplanner.backend.exception.OtpDeliveryException;
import com.travelplanner.backend.repository.UserRepository;
import com.travelplanner.backend.service.AuthService;
import com.travelplanner.backend.service.OtpService;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

@ExtendWith(MockitoExtension.class)
class OtpServiceUnitTests {

    @Mock
    private AuthService authService;

    @Mock
    private UserRepository userRepository;

    @Mock
    private JavaMailSender mailSender;

    @Mock
    private ObjectProvider<JavaMailSender> mailSenderProvider;

    private PasswordEncoder passwordEncoder;

    @BeforeEach
    void setUp() {
        passwordEncoder = new BCryptPasswordEncoder();
    }

    @Test
    void sendsPinViaGmailAndHidesDevOtpWhenEmailModeEnabled() {
        when(userRepository.existsByEmail("konark@gmail.com")).thenReturn(false);
        when(mailSenderProvider.getIfAvailable()).thenReturn(mailSender);

        OtpService otpService = new OtpService(
                authService,
                userRepository,
                passwordEncoder,
                mailSenderProvider,
                false,
                "meridian.sender@gmail.com",
                "abcdefghijklmnop",
                ""
        );

        OtpChallengeResponse challenge = otpService.requestRegisterOtp(
                new RegisterRequest("Konark", "konark@gmail.com", "secret123")
        );

        assertEquals("email", challenge.deliveryChannel());
        assertNull(challenge.devOtp());

        ArgumentCaptor<SimpleMailMessage> mailCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender).send(mailCaptor.capture());

        SimpleMailMessage sentMail = mailCaptor.getValue();
        assertNotNull(sentMail.getTo());
        assertEquals("konark@gmail.com", sentMail.getTo()[0]);
        assertEquals("meridian.sender@gmail.com", sentMail.getFrom());
        assertEquals("Your Meridian 6-digit verification PIN", sentMail.getSubject());

        Matcher matcher = Pattern.compile("\\b(\\d{6})\\b").matcher(sentMail.getText());
        assertTrue(matcher.find(), "Email body should contain the 6-digit verification PIN");
        String emailedPin = matcher.group(1);

        User createdUser = mock(User.class);
        when(authService.createPreEncodedUser(any(), any(), any())).thenReturn(createdUser);
        when(authService.issueAuthResponse(createdUser)).thenReturn(new AuthResponse("jwt-token", "Bearer", 3600_000L, null));

        AuthResponse auth = otpService.verifyOtp(new VerifyOtpRequest(challenge.challengeId(), emailedPin));
        assertEquals("jwt-token", auth.token());
    }

    @Test
    void rejectsOtpRequestWhenGmailCredentialsMissing() {
        when(userRepository.existsByEmail("konark@gmail.com")).thenReturn(false);
        when(mailSenderProvider.getIfAvailable()).thenReturn(mailSender);

        OtpService otpService = new OtpService(
                authService,
                userRepository,
                passwordEncoder,
                mailSenderProvider,
                false,
                "",
                "",
                ""
        );

        assertThrows(
                OtpDeliveryException.class,
                () -> otpService.requestRegisterOtp(new RegisterRequest("Konark", "konark@gmail.com", "secret123"))
        );
        verify(mailSender, never()).send(any(SimpleMailMessage.class));
    }
}
