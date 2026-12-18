import { Redirect, Stack, useSegments } from "expo-router";
import { useAuth } from "@clerk/clerk-expo";
import { ActivityIndicator, View } from "react-native";
function Layout() {
    const { isLoaded, isSignedIn } = useAuth();
    const segments = useSegments();

    if(!isLoaded){
        return (
            <View className="flex-1 items-center justify-center">
                <ActivityIndicator  size="large" color="#0000ff" />
            </View>
        );
    }

    const isAuthRoute = segments.some(
        (segment) => segment === "sign-in" || segment === "sign-up"
    );

    if (!isSignedIn && !isAuthRoute) {
        return <Redirect href="/sign-in" />;
    }

    if (isSignedIn && isAuthRoute) {
        return <Redirect href="/" />;
    }

    return(
        <Stack>
                <Stack.Screen name="(tabs)" options={{headerShown: false}} />
                <Stack.Screen name="exercise-detail" options={{headerShown:false,
                presentation: 'modal',
                gestureEnabled:true,
                animationTypeForReplace:'push',

                }} />
                <Stack.Screen name="live-coach" options={{headerShown:false,
                presentation: 'fullScreenModal',
                }} />
                <Stack.Screen name="sign-in" options={{headerShown: false}} />
                <Stack.Screen name="sign-up" options={{headerShown: false}} />
        </Stack>
    );
}

export default Layout;