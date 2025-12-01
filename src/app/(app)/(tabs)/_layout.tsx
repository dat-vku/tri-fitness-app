import { Tabs } from "expo-router";
import AntDesign from '@expo/vector-icons/AntDesign';
import FontAwesome5 from '@expo/vector-icons/FontAwesome5';
import { Image } from "react-native";
import { useUser } from "@clerk/clerk-expo";

 function Layout() {
    const { user } = useUser();

  return (
    <Tabs>
        <Tabs.Screen
            name="index"
            options={{
                headerShown: false,
                title:"Home",
                tabBarIcon: ({ color,size}) => (
                    <AntDesign name="home" size={24} color="black" />
                ),
            }}
        />

        <Tabs.Screen
            name="exercises"
            options={{
                headerShown: false,
                title:"Exercises",
                tabBarIcon: ({ color,size}) => (
                    <AntDesign name="book" size={24} color="black" />
                ),
            }}
        />

        <Tabs.Screen
            name="workout"
            options={{
                headerShown: false,
                title:"Workout",
                tabBarIcon: ({ color,size}) => (
                    <AntDesign name="plus" size={24} color="black" />
                ),
            }}
        />

        <Tabs.Screen
            name="active-workout"
            options={{
                headerShown: false,
                title:"Active Workout",
                href:null,
                tabBarStyle:{
                    display: "none",
                },
            }}
        />

        <Tabs.Screen
            name="history"
            options={{
                headerShown: false,
                title:"History",
                tabBarIcon: ({ color,size}) => (
                    <AntDesign name="clockcircle" size={24} color="black" />
                ),
            }}
        />

        <Tabs.Screen
        name="profile"
        options={{
            headerShown: false,
            title: "Profile",
            tabBarIcon: ({ color, size }) => (
            <Image
                source={{
                    uri:user?.imageUrl ?? user?.externalAccounts[0]?.imageUrl,
                }}
                className="rounded-full"
                style={{ width: 28, height: 28, borderRadius: 100 }}
            />
            ),
        }}
        />
    </Tabs>
  )
}

export default Layout;
