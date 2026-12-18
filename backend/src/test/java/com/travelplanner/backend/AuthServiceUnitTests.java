package com.travelplanner.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.travelplanner.backend.dto.AuthResponse;
import com.travelplanner.backend.dto.RegisterRequest;
import com.travelplanner.backend.entity.User;
import com.travelplanner.backend.exception.DuplicateEmailException;
import com.travelplanner.backend.repository.UserRepository;
import com.travelplanner.backend.security.JwtService;
import com.travelplanner.backend.service.AuthService;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

@ExtendWith(MockitoExtension.class)
class AuthServiceUnitTests {

    private static final String TEST_SECRET =
            "dHJhdmVsLXBsYW5uZXItdGVzdC1zZWNyZXQta2V5LW11c3QtYmUtMzItYnl0ZXM=";

    @Mock
    private UserRepository userRepository;

    @Mock
    private AuthenticationManager authenticationManager;

    private PasswordEncoder passwordEncoder;
    private JwtService jwtService;
    private AuthService authService;

    @BeforeEach
    void setUp() {
        passwordEncoder = new BCryptPasswordEncoder();
        jwtService = new JwtService(TEST_SECRET, 3600_000L);
        authService = new AuthService(userRepository, passwordEncoder, authenticationManager, jwtService);
    }

    @Test
    void registerHashesPasswordNormalizesEmailAndIssuesValidJwt() {
        when(userRepository.existsByEmail("aarav@example.com")).thenReturn(false);
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        AuthResponse response = authService.register(
                new RegisterRequest("Aarav", "  Aarav@Example.com ", "secret123")
        );

        ArgumentCaptor<User> userCaptor = ArgumentCaptor.forClass(User.class);
        verify(userRepository).save(userCaptor.capture());

        User saved = userCaptor.getValue();
        assertEquals("aarav@example.com", saved.getEmail());
        assertNotEquals("secret123", saved.getPasswordHash());
        assertTrue(passwordEncoder.matches("secret123", saved.getPasswordHash()));
        assertEquals("Bearer", response.tokenType());
        assertEquals("aarav@example.com", jwtService.extractUsername(response.token()));

        UserDetails details = new org.springframework.security.core.userdetails.User(
                saved.getEmail(),
                saved.getPasswordHash(),
                List.of(new SimpleGrantedAuthority("ROLE_USER"))
        );
        assertTrue(jwtService.isTokenValid(response.token(), details));
    }

    @Test
    void registerRejectsDuplicateEmail() {
        when(userRepository.existsByEmail("aarav@example.com")).thenReturn(true);

        assertThrows(
                DuplicateEmailException.class,
                () -> authService.register(new RegisterRequest("Aarav", "aarav@example.com", "secret123"))
        );
        verify(userRepository, never()).save(any());
    }
}
