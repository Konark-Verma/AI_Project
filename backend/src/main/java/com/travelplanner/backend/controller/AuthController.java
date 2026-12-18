package com.travelplanner.backend.controller;

import com.travelplanner.backend.dto.AuthResponse;
import com.travelplanner.backend.dto.LoginRequest;
import com.travelplanner.backend.dto.OtpChallengeResponse;
import com.travelplanner.backend.dto.RegisterRequest;
import com.travelplanner.backend.dto.ResendOtpRequest;
import com.travelplanner.backend.dto.UserResponse;
import com.travelplanner.backend.dto.VerifyOtpRequest;
import com.travelplanner.backend.service.AuthService;
import com.travelplanner.backend.service.OtpService;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * REST endpoints for registration, JWT login, 2-step OTP verification, and current-user profile lookup.
 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;
    private final OtpService otpService;

    public AuthController(AuthService authService, OtpService otpService) {
        this.authService = authService;
        this.otpService = otpService;
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public AuthResponse register(@Valid @RequestBody RegisterRequest request) {
        return authService.register(request);
    }

    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody LoginRequest request) {
        return authService.login(request);
    }

    @PostMapping("/otp/request-login")
    public OtpChallengeResponse requestLoginOtp(@Valid @RequestBody LoginRequest request) {
        return otpService.requestLoginOtp(request);
    }

    @PostMapping("/otp/request-register")
    public OtpChallengeResponse requestRegisterOtp(@Valid @RequestBody RegisterRequest request) {
        return otpService.requestRegisterOtp(request);
    }

    @PostMapping("/otp/verify")
    public AuthResponse verifyOtp(@Valid @RequestBody VerifyOtpRequest request) {
        return otpService.verifyOtp(request);
    }

    @PostMapping("/otp/resend")
    public OtpChallengeResponse resendOtp(@Valid @RequestBody ResendOtpRequest request) {
        return otpService.resendOtp(request.challengeId());
    }

    @GetMapping("/me")
    @SecurityRequirement(name = "bearerAuth")
    public UserResponse me(@AuthenticationPrincipal UserDetails userDetails) {
        return authService.getCurrentUser(userDetails.getUsername());
    }
}
